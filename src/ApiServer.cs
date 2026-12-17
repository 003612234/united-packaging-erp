using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;

namespace UnitedERP
{
    public class SimpleHttpContext
    {
        public TcpClient Client { get; set; }
        public NetworkStream Stream { get; set; }
        public string Method { get; set; }
        public string Path { get; set; }
        public Dictionary<string, string> Query { get; set; }
        public Dictionary<string, string> Headers { get; set; }
        public string BodyText { get; set; }
        public bool Responded { get; set; }

        public SimpleHttpContext()
        {
            Query = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            Headers = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        }
    }

    public class ApiServer
    {
        private readonly DataStore _store;
        private readonly string _webDir;
        private readonly JavaScriptSerializer _json;
        private readonly Dictionary<string, int> _sessions = new Dictionary<string, int>();
        private readonly object _sessionLock = new object();
        private TcpListener _listener;
        private volatile bool _running;

        public ApiServer(DataStore store, string webDir)
        {
            _store = store;
            _webDir = webDir;
            _json = new JavaScriptSerializer();
            _json.MaxJsonLength = int.MaxValue;
        }

        public void Start(int port)
        {
            try
            {
                _listener = new TcpListener(IPAddress.Any, port);
                _listener.Start();
            }
            catch
            {
                _listener = new TcpListener(IPAddress.Loopback, port);
                _listener.Start();
            }
            _running = true;
            Console.WriteLine("United Packaging ERP Server listening on http://localhost:" + port + "/");

            while (_running)
            {
                try
                {
                    var client = _listener.AcceptTcpClient();
                    ThreadPool.QueueUserWorkItem(delegate { ProcessClient(client); });
                }
                catch (SocketException)
                {
                    if (!_running) break;
                }
                catch (Exception ex)
                {
                    Console.WriteLine("Listener error: " + ex.Message);
                }
            }
        }

        public void Stop()
        {
            _running = false;
            if (_listener != null)
            {
                try { _listener.Stop(); } catch { }
            }
        }

        private void ProcessClient(TcpClient client)
        {
            SimpleHttpContext ctx = null;
            try
            {
                client.ReceiveTimeout = 30000;
                client.SendTimeout = 30000;
                NetworkStream stream = client.GetStream();
                ctx = ReadHttpRequest(client, stream);
                if (ctx == null) { client.Close(); return; }
                HandleContext(ctx);
            }
            catch (Exception ex)
            {
                if (ctx != null && !ctx.Responded)
                {
                    try { WriteJson(ctx, 500, new Dictionary<string, object> { { "error", ex.Message } }); } catch { }
                }
            }
            finally
            {
                try { client.Close(); } catch { }
            }
        }

        private SimpleHttpContext ReadHttpRequest(TcpClient client, NetworkStream stream)
        {
            var headerBytes = new MemoryStream();
            byte[] buf = new byte[1];
            int match = 0;
            while (headerBytes.Length < 65536)
            {
                int b = stream.ReadByte();
                if (b < 0) return null;
                headerBytes.WriteByte((byte)b);
                if ((match == 0 && b == '\r') || (match == 1 && b == '\n') || (match == 2 && b == '\r') || (match == 3 && b == '\n'))
                {
                    match++;
                    if (match == 4) break;
                }
                else
                {
                    match = (b == '\r') ? 1 : 0;
                }
            }

            string headerText = Encoding.ASCII.GetString(headerBytes.ToArray());
            string[] lines = headerText.Split(new[] { "\r\n" }, StringSplitOptions.RemoveEmptyEntries);
            if (lines.Length == 0) return null;

            string[] reqParts = lines[0].Split(' ');
            if (reqParts.Length < 2) return null;

            var ctx = new SimpleHttpContext
            {
                Client = client,
                Stream = stream,
                Method = reqParts[0].ToUpperInvariant()
            };

            string rawUrl = reqParts[1];
            int qIdx = rawUrl.IndexOf('?');
            if (qIdx >= 0)
            {
                ctx.Path = Uri.UnescapeDataString(rawUrl.Substring(0, qIdx));
                string qs = rawUrl.Substring(qIdx + 1);
                foreach (string pair in qs.Split('&'))
                {
                    if (string.IsNullOrEmpty(pair)) continue;
                    int eq = pair.IndexOf('=');
                    if (eq >= 0)
                        ctx.Query[Uri.UnescapeDataString(pair.Substring(0, eq))] = Uri.UnescapeDataString(pair.Substring(eq + 1).Replace('+', ' '));
                    else
                        ctx.Query[Uri.UnescapeDataString(pair)] = "";
                }
            }
            else
            {
                ctx.Path = Uri.UnescapeDataString(rawUrl);
            }

            for (int i = 1; i < lines.Length; i++)
            {
                int col = lines[i].IndexOf(':');
                if (col > 0)
                {
                    ctx.Headers[lines[i].Substring(0, col).Trim()] = lines[i].Substring(col + 1).Trim();
                }
            }

            int contentLen = 0;
            if (ctx.Headers.ContainsKey("Content-Length")) int.TryParse(ctx.Headers["Content-Length"], out contentLen);
            if (contentLen > 0)
            {
                byte[] bodyBytes = new byte[contentLen];
                int readTotal = 0;
                while (readTotal < contentLen)
                {
                    int n = stream.Read(bodyBytes, readTotal, contentLen - readTotal);
                    if (n <= 0) break;
                    readTotal += n;
                }
                ctx.BodyText = Encoding.UTF8.GetString(bodyBytes, 0, readTotal);
            }
            else
            {
                ctx.BodyText = "";
            }
            return ctx;
        }

        private void HandleContext(SimpleHttpContext ctx)
        {
            string path = ctx.Path;
            string method = ctx.Method;

            try
            {
                if (method == "OPTIONS")
                {
                    WriteBytes(ctx, 200, "text/plain", new byte[0], null);
                    return;
                }
                if (path.StartsWith("/api/"))
                {
                    HandleApi(ctx, method, path);
                }
                else
                {
                    ServeStatic(ctx, path);
                }
            }
            catch (Exception ex)
            {
                WriteJson(ctx, 500, new Dictionary<string, object> { { "error", ex.Message } });
            }
        }

        private void ServeStatic(SimpleHttpContext ctx, string path)
        {
            if (path == "/") path = "/index.html";
            string rel = path.TrimStart('/').Replace('/', Path.DirectorySeparatorChar);
            string full = Path.GetFullPath(Path.Combine(_webDir, rel));
            if (!full.StartsWith(Path.GetFullPath(_webDir), StringComparison.OrdinalIgnoreCase) || !File.Exists(full))
            {
                full = Path.Combine(_webDir, "index.html");
            }
            byte[] bytes = File.ReadAllBytes(full);
            string ext = Path.GetExtension(full).ToLowerInvariant();
            string ct = "text/html; charset=utf-8";
            if (ext == ".css") ct = "text/css; charset=utf-8";
            else if (ext == ".js") ct = "application/javascript; charset=utf-8";
            else if (ext == ".json") ct = "application/json; charset=utf-8";
            WriteBytes(ctx, 200, ct, bytes, null);
        }

        private void HandleApi(SimpleHttpContext ctx, string method, string path)
        {
            // Public endpoints
            if (path == "/api/health" && method == "GET")
            {
                WriteJson(ctx, 200, new Dictionary<string, object> { { "ok", true }, { "company", _store.Db.Settings.CompanyName } });
                return;
            }
            if (path == "/api/demo-users" && method == "GET")
            {
                var list = new List<object>();
                lock (_store.SyncRoot)
                {
                    foreach (var u in _store.Db.Users)
                    {
                        if (!u.IsActive) continue;
                        list.Add(new Dictionary<string, object> {
                            { "username", u.Username }, { "name", u.Name }, { "roleCode", u.RoleCode }, { "roleName", u.RoleName }
                        });
                    }
                }
                WriteJson(ctx, 200, new Dictionary<string, object> { { "users", list } });
                return;
            }
            if (path == "/api/login" && method == "POST")
            {
                var body = ReadJsonBody(ctx);
                string username = GetStr(body, "username").Trim();
                string pin = GetStr(body, "pin").Trim();
                UserAccount found = null;
                lock (_store.SyncRoot)
                {
                    foreach (var u in _store.Db.Users)
                    {
                        if (u.IsActive && string.Equals(u.Username, username, StringComparison.OrdinalIgnoreCase) && u.Pin == pin)
                        {
                            found = u;
                            break;
                        }
                    }
                }
                if (found == null)
                {
                    WriteJson(ctx, 401, new Dictionary<string, object> { { "error", "Invalid username or PIN" } });
                    return;
                }
                string token = Guid.NewGuid().ToString("N");
                lock (_sessionLock) { _sessions[token] = found.Id; }
                WriteJson(ctx, 200, new Dictionary<string, object> {
                    { "token", token },
                    { "user", SanitizeUser(found) }
                });
                return;
            }

            // Authenticated endpoints
            UserAccount me = GetAuthUser(ctx);
            if (me == null)
            {
                WriteJson(ctx, 401, new Dictionary<string, object> { { "error", "Unauthorized. Please login." } });
                return;
            }

            if (path == "/api/logout" && method == "POST")
            {
                string tok = ctx.Headers.ContainsKey("X-Auth-Token") ? ctx.Headers["X-Auth-Token"] : "";
                lock (_sessionLock) { _sessions.Remove(tok); }
                WriteJson(ctx, 200, new Dictionary<string, object> { { "ok", true } });
                return;
            }
            if (path == "/api/me" && method == "GET")
            {
                WriteJson(ctx, 200, new Dictionary<string, object> { { "user", SanitizeUser(me) } });
                return;
            }
            if (path == "/api/progress" && method == "GET")
            {
                WriteJson(ctx, 200, BuildProgressSnapshot());
                return;
            }
            if (path == "/api/export/excel" && method == "GET")
            {
                byte[] xlsx;
                lock (_store.SyncRoot) { xlsx = ExcelExporter.BuildWorkbook(_store.Db); }
                WriteBytes(ctx, 200, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", xlsx,
                    "Content-Disposition: attachment; filename=\"United_Packaging_ERP_Report.xlsx\"");
                return;
            }

            // Masters & POs
            if (path == "/api/masters" && method == "GET")
            {
                lock (_store.SyncRoot)
                {
                    WriteJson(ctx, 200, new Dictionary<string, object> {
                        { "items", _store.Db.Items },
                        { "parties", _store.Db.Parties },
                        { "settings", SafeSettings() }
                    });
                }
                return;
            }
            if (path == "/api/masters/items" && method == "POST")
            {
                if (!HasAny(me, "ALL", "PROD_HEAD", "STOCK")) { WriteJson(ctx, 403, Err("Access denied")); return; }
                var b = ReadJsonBody(ctx);
                lock (_store.SyncRoot)
                {
                    var route = new List<string>();
                    var arr = b.ContainsKey("machineRoute") ? b["machineRoute"] as System.Collections.IEnumerable : null;
                    if (arr != null) foreach (var o in arr) route.Add(Convert.ToString(o));
                    if (route.Count == 0) route.AddRange(new[] { "CORRUGATION", "PASTING", "ROTARY", "PINNING" });

                    var it = new ItemMaster
                    {
                        Id = _store.NextSeq(),
                        ItemCode = GetStr(b, "itemCode"),
                        ItemName = GetStr(b, "itemName"),
                        Category = string.IsNullOrEmpty(GetStr(b, "category")) ? "BOX" : GetStr(b, "category"),
                        CustomerId = GetInt(b, "customerId"),
                        Ply = GetInt(b, "ply") > 0 ? GetInt(b, "ply") : 3,
                        DeckleCm = GetDouble(b, "deckleCm"),
                        CuttingSizeCm = GetDouble(b, "cuttingSizeCm"),
                        BoardSizeLabel = GetStr(b, "boardSizeLabel"),
                        UpsPerBoard = GetInt(b, "upsPerBoard") > 0 ? GetInt(b, "upsPerBoard") : 1,
                        DefaultGsm = GetInt(b, "defaultGsm") > 0 ? GetInt(b, "defaultGsm") : 140,
                        DefaultBf = GetInt(b, "defaultBf") > 0 ? GetInt(b, "defaultBf") : 18,
                        MachineRoute = route,
                        DefaultSaleType = string.IsNullOrEmpty(GetStr(b, "defaultSaleType")) ? "REGULAR" : GetStr(b, "defaultSaleType"),
                        HsnCode = GetStr(b, "defaultSaleType") == "JOB_WORK" ? "998832" : "48191010",
                        GstRate = GetStr(b, "defaultSaleType") == "JOB_WORK" ? 18 : 5
                    };
                    if (string.IsNullOrEmpty(it.ItemCode)) it.ItemCode = "ITM-" + it.Id;
                    _store.Db.Items.Add(it);
                    _store.AddAudit(me.Name, "CREATE", "ITEM", it.Id, "Created item recipe: " + it.ItemName);
                    _store.Save();
                    WriteJson(ctx, 200, new Dictionary<string, object> { { "item", it } });
                }
                return;
            }
            if (path == "/api/pos" && method == "GET")
            {
                lock (_store.SyncRoot)
                {
                    var enriched = new List<object>();
                    foreach (var po in _store.Db.PurchaseOrders)
                    {
                        var lines = new List<object>();
                        foreach (var l in po.Items)
                        {
                            int readyBoard = FindStockQty("CORRUGATED_BOARD", l.ItemName, l.ItemId);
                            int twoPly = FindStockQty("2_PLY", l.ItemName, l.ItemId);
                            int paper = FindStockQty("PAPER_SHEET", l.ItemName, l.ItemId);
                            int boxOrPad = FindStockQty("BOX", l.ItemName, l.ItemId) + FindStockQty("PAD", l.ItemName, l.ItemId);
                            lines.Add(new Dictionary<string, object> {
                                { "id", l.Id }, { "poId", l.PoId }, { "itemId", l.ItemId }, { "itemName", l.ItemName },
                                { "orderedQty", l.OrderedQty }, { "producedQty", l.ProducedQty }, { "dispatchedQty", l.DispatchedQty },
                                { "pendingQty", Math.Max(0, l.OrderedQty - l.DispatchedQty) }, { "rate", l.Rate },
                                { "readyBoardStock", readyBoard }, { "twoPlyStock", twoPly }, { "paperStock", paper }, { "finishedStock", boxOrPad }
                            });
                        }
                        enriched.Add(new Dictionary<string, object> {
                            { "id", po.Id }, { "poNumber", po.PoNumber }, { "customerId", po.CustomerId }, { "customerName", po.CustomerName },
                            { "poDate", po.PoDate }, { "dueDate", po.DueDate }, { "orderType", po.OrderType }, { "status", po.Status }, { "items", lines }
                        });
                    }
                    WriteJson(ctx, 200, new Dictionary<string, object> { { "pos", enriched }, { "workOrders", _store.Db.WorkOrders } });
                }
                return;
            }
            if (path == "/api/pos" && method == "POST")
            {
                if (!HasAny(me, "ALL", "PROD_HEAD", "STOCK")) { WriteJson(ctx, 403, Err("Access denied")); return; }
                var b = ReadJsonBody(ctx);
                lock (_store.SyncRoot)
                {
                    int custId = GetInt(b, "customerId");
                    Party cust = FindParty(custId);
                    ItemMaster item = FindItem(GetInt(b, "itemId"));
                    if (cust == null || item == null) { WriteJson(ctx, 400, Err("Valid customer and item required")); return; }
                    int qty = GetInt(b, "orderedQty");
                    if (qty <= 0) { WriteJson(ctx, 400, Err("Ordered qty must be > 0")); return; }
                    double rate = GetDouble(b, "rate");
                    string poNo = GetStr(b, "poNumber");
                    if (string.IsNullOrEmpty(poNo)) poNo = "PO/" + DateTime.Now.ToString("MMdd") + "/" + _store.NextSeq();

                    var po = new PurchaseOrder
                    {
                        Id = _store.NextSeq(),
                        PoNumber = poNo,
                        CustomerId = cust.Id,
                        CustomerName = cust.Name,
                        PoDate = _store.TodayStr(),
                        DueDate = string.IsNullOrEmpty(GetStr(b, "dueDate")) ? DateTime.Now.AddDays(3).ToString("yyyy-MM-dd") : GetStr(b, "dueDate"),
                        OrderType = string.IsNullOrEmpty(GetStr(b, "orderType")) ? item.DefaultSaleType : GetStr(b, "orderType"),
                        Status = "OPEN"
                    };
                    po.Items.Add(new PoLineItem
                    {
                        Id = _store.NextSeq(),
                        PoId = po.Id,
                        ItemId = item.Id,
                        ItemName = item.ItemName,
                        OrderedQty = qty,
                        Rate = rate > 0 ? rate : 20.0
                    });
                    _store.Db.PurchaseOrders.Insert(0, po);
                    _store.AddAudit(me.Name, "CREATE", "PO", po.Id, "Created PO " + po.PoNumber + " for " + item.ItemName + " Qty " + qty);
                    _store.Save();
                    WriteJson(ctx, 200, new Dictionary<string, object> { { "po", po } });
                }
                return;
            }
            if (path == "/api/work-orders/execute" && method == "POST")
            {
                if (!HasAny(me, "ALL", "PROD_HEAD", "EXECUTE_WO")) { WriteJson(ctx, 403, Err("Only Production Head or Owner can execute work orders.")); return; }
                var b = ReadJsonBody(ctx);
                lock (_store.SyncRoot)
                {
                    int poId = GetInt(b, "poId");
                    int lineId = GetInt(b, "poLineItemId");
                    int targetQty = GetInt(b, "targetQty");
                    int useReadyBoard = GetInt(b, "useReadyBoardQty");
                    int use2Ply = GetInt(b, "use2PlyQty");
                    bool skipToDownstream = GetBool(b, "skipToDownstream");

                    PurchaseOrder po = null;
                    PoLineItem line = null;
                    foreach (var p in _store.Db.PurchaseOrders)
                    {
                        if (p.Id == poId)
                        {
                            po = p;
                            foreach (var l in p.Items) if (l.Id == lineId) line = l;
                        }
                    }
                    if (po == null || line == null || targetQty <= 0)
                    {
                        WriteJson(ctx, 400, Err("Invalid PO line or target qty"));
                        return;
                    }
                    ItemMaster item = FindItem(line.ItemId);
                    var route = (item != null && item.MachineRoute.Count > 0)
                        ? new List<string>(item.MachineRoute)
                        : new List<string> { "CORRUGATION", "PASTING", "ROTARY", "PINNING" };

                    string startStage = route[0];
                    if (useReadyBoard > 0)
                    {
                        _store.AdjustStock("CORRUGATED_BOARD", line.ItemName, line.ItemId, -useReadyBoard, "CONSUME", po.PoNumber, me.Name);
                        if (skipToDownstream || useReadyBoard >= targetQty)
                        {
                            startStage = NextAfter(route, "PASTING");
                            if (string.IsNullOrEmpty(startStage)) startStage = route[route.Count - 1];
                        }
                    }
                    else if (use2Ply > 0)
                    {
                        _store.AdjustStock("2_PLY", line.ItemName, line.ItemId, -use2Ply, "CONSUME", po.PoNumber, me.Name);
                        if (route.Contains("PASTING")) startStage = "PASTING";
                    }

                    var wo = new WorkOrder
                    {
                        Id = _store.NextSeq(),
                        WoNumber = "WO-" + DateTime.Now.ToString("MMdd") + "-" + _store.NextSeq(),
                        PoId = po.Id,
                        PoNumber = po.PoNumber,
                        PoLineItemId = line.Id,
                        ItemId = line.ItemId,
                        ItemName = line.ItemName,
                        CustomerName = po.CustomerName,
                        PlannedDate = _store.TodayStr(),
                        TargetQty = targetQty,
                        UseReadyBoardQty = useReadyBoard,
                        Use2PlyQty = use2Ply,
                        MachineRoute = route,
                        CurrentStage = startStage,
                        Status = "IN_PRODUCTION",
                        ExecutedByName = me.Name
                    };
                    po.Status = "IN_PROGRESS";
                    _store.Db.WorkOrders.Insert(0, wo);
                    _store.AddAudit(me.Name, "EXECUTE", "WORK_ORDER", wo.Id, string.Format("Executed {0} ({1} Qty {2}) -> {3}", wo.WoNumber, wo.ItemName, targetQty, startStage));
                    _store.Save();
                    WriteJson(ctx, 200, new Dictionary<string, object> { { "workOrder", wo } });
                }
                return;
            }
            if (path == "/api/work-orders/confirm-final" && method == "POST")
            {
                if (!HasAny(me, "ALL", "PROD_HEAD", "CONFIRM_FINAL")) { WriteJson(ctx, 403, Err("Only Production Head or Owner can confirm final box quantity.")); return; }
                var b = ReadJsonBody(ctx);
                lock (_store.SyncRoot)
                {
                    int woId = GetInt(b, "workOrderId");
                    int confirmedQty = GetInt(b, "confirmedQty");
                    WorkOrder wo = FindWo(woId);
                    if (wo == null || confirmedQty <= 0) { WriteJson(ctx, 400, Err("Valid work order and confirmed qty required")); return; }

                    wo.FinalConfirmedQty = confirmedQty;
                    wo.FinalConfirmedByName = me.Name;
                    wo.FinalConfirmedAt = _store.NowStr();
                    wo.Status = "CONFIRMED";
                    wo.CurrentStage = "COMPLETED";

                    ItemMaster item = FindItem(wo.ItemId);
                    string finStage = (item != null && item.Category == "PAD") ? "PAD" : "BOX";
                    _store.AdjustStock(finStage, wo.ItemName, wo.ItemId, confirmedQty, "PRODUCE", wo.WoNumber, me.Name);

                    foreach (var p in _store.Db.PurchaseOrders)
                    {
                        if (p.Id == wo.PoId)
                        {
                            foreach (var l in p.Items) if (l.Id == wo.PoLineItemId) l.ProducedQty += confirmedQty;
                        }
                    }
                    _store.AddAudit(me.Name, "FINAL_CONFIRM", "WORK_ORDER", wo.Id, string.Format("Confirmed {0} final qty {1} into {2} stock", wo.WoNumber, confirmedQty, finStage));
                    _store.Save();
                    WriteJson(ctx, 200, new Dictionary<string, object> { { "workOrder", wo } });
                }
                return;
            }

            // Corrugation Machine
            if (path == "/api/machines/corrugation/queue" && method == "GET")
            {
                lock (_store.SyncRoot)
                {
                    var wos = new List<object>();
                    foreach (var wo in _store.Db.WorkOrders)
                    {
                        if (wo.Status == "IN_PRODUCTION" && wo.CurrentStage == "CORRUGATION")
                        {
                            ItemMaster item = FindItem(wo.ItemId);
                            var suggested = SuggestReelsForItem(item);
                            wos.Add(new Dictionary<string, object> {
                                { "workOrder", wo },
                                { "recipe", item },
                                { "suggestedReels", suggested }
                            });
                        }
                    }
                    var availReels = new List<ReelItem>();
                    foreach (var r in _store.Db.Reels) if (r.Status == "AVAILABLE" && r.CurrentWeightKg > 0) availReels.Add(r);

                    WriteJson(ctx, 200, new Dictionary<string, object> {
                        { "queue", wos },
                        { "availableReels", availReels },
                        { "recentLogs", _store.Db.CorrugationLogs },
                        { "editWindowDays", _store.Db.Settings.EditWindowDays }
                    });
                }
                return;
            }
            if (path == "/api/machines/corrugation/log" && method == "POST")
            {
                if (!HasAny(me, "ALL", "MACHINE_CORRUGATION", "PROD_HEAD")) { WriteJson(ctx, 403, Err("Access denied")); return; }
                var b = ReadJsonBody(ctx);
                lock (_store.SyncRoot)
                {
                    WorkOrder wo = FindWo(GetInt(b, "workOrderId"));
                    if (wo == null) { WriteJson(ctx, 400, Err("Work Order not found")); return; }

                    bool isManual = GetBool(b, "isManualReel");
                    ReelItem reel = null;
                    if (isManual)
                    {
                        double initWt = GetDouble(b, "manualWeightKg");
                        if (initWt <= 0) initWt = GetDouble(b, "consumedWeightKg");
                        reel = new ReelItem
                        {
                            Id = _store.NextSeq(),
                            ReelNo = string.IsNullOrEmpty(GetStr(b, "manualReelNo")) ? ("M-" + _store.NextSeq()) : GetStr(b, "manualReelNo"),
                            Particulars = "Manual Operator Entry",
                            Gsm = GetInt(b, "gsm") > 0 ? GetInt(b, "gsm") : 140,
                            DeckleCm = GetDouble(b, "deckleCm") > 0 ? GetDouble(b, "deckleCm") : 90,
                            Bf = GetInt(b, "bf") > 0 ? GetInt(b, "bf") : 18,
                            Grade = "Bf",
                            InitialWeightKg = initWt,
                            CurrentWeightKg = initWt,
                            RatePerKg = 40,
                            Value = initWt * 40,
                            IsBitReel = false,
                            Status = "AVAILABLE"
                        };
                        _store.Db.Reels.Insert(0, reel);
                    }
                    else
                    {
                        int rid = GetInt(b, "reelId");
                        foreach (var r in _store.Db.Reels) if (r.Id == rid) { reel = r; break; }
                    }
                    if (reel == null) { WriteJson(ctx, 400, Err("Reel not found")); return; }

                    double consumed = GetDouble(b, "consumedWeightKg");
                    if (consumed <= 0 || consumed > reel.CurrentWeightKg + 0.01)
                    {
                        WriteJson(ctx, 400, Err(string.Format("Consumed weight must be between 1 and {0:F1} kg", reel.CurrentWeightKg)));
                        return;
                    }
                    reel.CurrentWeightKg = Math.Round(reel.CurrentWeightKg - consumed, 2);
                    reel.Value = Math.Round(reel.CurrentWeightKg * reel.RatePerKg, 2);
                    if (reel.CurrentWeightKg <= 0.5)
                    {
                        reel.CurrentWeightKg = 0;
                        reel.Status = "EXHAUSTED";
                    }
                    else
                    {
                        reel.IsBitReel = true;
                    }
                    _store.AddLedger("REEL", string.Format("Reel {0} ({1}G {2}cm {3}Bf)", reel.ReelNo, reel.Gsm, reel.DeckleCm, reel.Bf), "CONSUME", -consumed, reel.CurrentWeightKg, wo.WoNumber, me.Name);

                    int twoPly = GetInt(b, "twoPlyQty");
                    int paperQty = GetInt(b, "paperSheetQty");
                    double cs = GetDouble(b, "cuttingSizeCm");
                    double wasteKg = GetDouble(b, "wasteKg");
                    bool forward = GetBool(b, "forwardToNext");

                    if (twoPly > 0) _store.AdjustStock("2_PLY", wo.ItemName, wo.ItemId, twoPly, "PRODUCE", wo.WoNumber, me.Name);
                    if (paperQty > 0) _store.AdjustStock("PAPER_SHEET", wo.ItemName, wo.ItemId, paperQty, "PRODUCE", wo.WoNumber, me.Name);

                    var log = new CorrugationLog
                    {
                        Id = _store.NextSeq(),
                        WorkOrderId = wo.Id,
                        WoNumber = wo.WoNumber,
                        ItemName = wo.ItemName,
                        OperatorId = me.Id,
                        OperatorName = me.Name,
                        LogDate = _store.TodayStr(),
                        ReelId = reel.Id,
                        ReelNo = reel.ReelNo,
                        Gsm = reel.Gsm,
                        DeckleCm = reel.DeckleCm,
                        Bf = reel.Bf,
                        CuttingSizeCm = cs,
                        ConsumedWeightKg = consumed,
                        BitReelRemainingKg = reel.CurrentWeightKg,
                        TwoPlyQty = twoPly,
                        PaperSheetQty = paperQty,
                        WasteKg = wasteKg,
                        IsManualReel = isManual,
                        CreatedAt = _store.NowStr()
                    };
                    _store.Db.CorrugationLogs.Insert(0, log);

                    if (forward)
                    {
                        AdvanceWorkOrderStage(wo);
                    }
                    _store.AddAudit(me.Name, "CORRUGATION_ENTRY", "WORK_ORDER", wo.Id, string.Format("Reel {0}: -{1}kg (Bit {2}kg), 2Ply +{3}, Paper +{4}", reel.ReelNo, consumed, reel.CurrentWeightKg, twoPly, paperQty));
                    _store.Save();
                    WriteJson(ctx, 200, new Dictionary<string, object> { { "log", log }, { "workOrder", wo } });
                }
                return;
            }

            // Downstream Machines (PASTING, ROTARY, PRINTING, SLOTTING, DIE_CUTTING, PINNING, HAND_GLUING)
            if (path.StartsWith("/api/machines/stage/") && method == "GET")
            {
                string code = path.Substring("/api/machines/stage/".Length).ToUpperInvariant();
                lock (_store.SyncRoot)
                {
                    var wos = new List<object>();
                    foreach (var wo in _store.Db.WorkOrders)
                    {
                        if (wo.Status == "IN_PRODUCTION" && wo.CurrentStage == code)
                        {
                            ItemMaster item = FindItem(wo.ItemId);
                            int prevOutput = FindLastStageOutput(wo.Id, wo.TargetQty);
                            wos.Add(new Dictionary<string, object> {
                                { "workOrder", wo },
                                { "recipe", item },
                                { "suggestedInputQty", prevOutput },
                                { "twoPlyStock", FindStockQty("2_PLY", wo.ItemName, wo.ItemId) },
                                { "paperStock", FindStockQty("PAPER_SHEET", wo.ItemName, wo.ItemId) }
                            });
                        }
                    }
                    var logs = new List<MachineStageLog>();
                    foreach (var l in _store.Db.MachineLogs) if (l.MachineCode == code) logs.Add(l);
                    WriteJson(ctx, 200, new Dictionary<string, object> {
                        { "machineCode", code },
                        { "queue", wos },
                        { "recentLogs", logs },
                        { "editWindowDays", _store.Db.Settings.EditWindowDays },
                        { "wasteAlertPct", _store.Db.Settings.WasteAlertPct }
                    });
                }
                return;
            }
            if (path.StartsWith("/api/machines/stage/") && method == "POST")
            {
                string code = path.Substring("/api/machines/stage/".Length).ToUpperInvariant();
                if (!HasAny(me, "ALL", "PROD_HEAD", "MACHINE_" + code)) { WriteJson(ctx, 403, Err("Access denied for " + code)); return; }
                var b = ReadJsonBody(ctx);
                lock (_store.SyncRoot)
                {
                    WorkOrder wo = FindWo(GetInt(b, "workOrderId"));
                    if (wo == null) { WriteJson(ctx, 400, Err("Work Order not found")); return; }

                    int inputQty = GetInt(b, "inputQty");
                    int outputQty = GetInt(b, "outputQty");
                    int wasteQty = GetInt(b, "wasteQty");
                    int ups = GetInt(b, "upsMultiplier") > 0 ? GetInt(b, "upsMultiplier") : 1;
                    int ply = GetInt(b, "ply") > 0 ? GetInt(b, "ply") : 3;
                    string boardSize = GetStr(b, "boardSize");
                    string notes = GetStr(b, "notes");
                    bool forward = GetBool(b, "forwardToNext");

                    bool highWaste = (inputQty > 0) && ((wasteQty * 100.0 / inputQty) > _store.Db.Settings.WasteAlertPct);

                    if (code == "PASTING" && outputQty > 0)
                    {
                        int used2Ply = Math.Min(outputQty, FindStockQty("2_PLY", wo.ItemName, wo.ItemId));
                        if (used2Ply > 0) _store.AdjustStock("2_PLY", wo.ItemName, wo.ItemId, -used2Ply, "CONSUME", wo.WoNumber, me.Name);
                        int usedPaper = Math.Min(outputQty, FindStockQty("PAPER_SHEET", wo.ItemName, wo.ItemId));
                        if (usedPaper > 0) _store.AdjustStock("PAPER_SHEET", wo.ItemName, wo.ItemId, -usedPaper, "CONSUME", wo.WoNumber, me.Name);
                        _store.AdjustStock("CORRUGATED_BOARD", wo.ItemName, wo.ItemId, outputQty, "PRODUCE", wo.WoNumber, me.Name);
                    }
                    else if (code == "ROTARY" && inputQty > 0)
                    {
                        int curBd = FindStockQty("CORRUGATED_BOARD", wo.ItemName, wo.ItemId);
                        if (curBd > 0) _store.AdjustStock("CORRUGATED_BOARD", wo.ItemName, wo.ItemId, -Math.Min(inputQty, curBd), "CONSUME", wo.WoNumber, me.Name);
                    }

                    var log = new MachineStageLog
                    {
                        Id = _store.NextSeq(),
                        WorkOrderId = wo.Id,
                        WoNumber = wo.WoNumber,
                        ItemName = wo.ItemName,
                        MachineCode = code,
                        OperatorId = me.Id,
                        OperatorName = me.Name,
                        LogDate = _store.TodayStr(),
                        BoardSize = boardSize,
                        Ply = ply,
                        InputQty = inputQty,
                        OutputQty = outputQty,
                        WasteQty = wasteQty,
                        UpsMultiplier = ups,
                        HighWasteAlert = highWaste,
                        Notes = notes,
                        CreatedAt = _store.NowStr()
                    };
                    _store.Db.MachineLogs.Insert(0, log);
                    if (forward) AdvanceWorkOrderStage(wo);

                    _store.AddAudit(me.Name, code + "_ENTRY", "WORK_ORDER", wo.Id, string.Format("{0}: In {1}, Out {2}, Waste {3} -> Next: {4}", code, inputQty, outputQty, wasteQty, wo.CurrentStage));
                    _store.Save();
                    WriteJson(ctx, 200, new Dictionary<string, object> { { "log", log }, { "workOrder", wo } });
                }
                return;
            }
            if (path == "/api/machines/log/edit" && method == "POST")
            {
                var b = ReadJsonBody(ctx);
                lock (_store.SyncRoot)
                {
                    int logId = GetInt(b, "logId");
                    int newOut = GetInt(b, "outputQty");
                    int newWaste = GetInt(b, "wasteQty");
                    MachineStageLog log = null;
                    foreach (var l in _store.Db.MachineLogs) if (l.Id == logId) { log = l; break; }
                    if (log == null) { WriteJson(ctx, 404, Err("Log not found")); return; }

                    DateTime dt;
                    DateTime.TryParse(log.LogDate, out dt);
                    double ageDays = (DateTime.Now.Date - dt.Date).TotalDays;
                    bool isOwner = me.RoleCode == "OWNER_ADMIN";
                    if (!isOwner && ageDays > _store.Db.Settings.EditWindowDays)
                    {
                        WriteJson(ctx, 403, new Dictionary<string, object> {
                            { "error", string.Format("Edit window ({0} days) expired. Please send an Edit Request to Owner/Admin.", _store.Db.Settings.EditWindowDays) },
                            { "requiresEditRequest", true }
                        });
                        return;
                    }
                    int oldOut = log.OutputQty;
                    int oldWaste = log.WasteQty;
                    log.OutputQty = newOut;
                    log.WasteQty = newWaste;
                    _store.AddAudit(me.Name, "EDIT_LOG", "MACHINE_LOG", log.Id, string.Format("Edited {0} Out {1}->{2}, Waste {3}->{4}", log.MachineCode, oldOut, newOut, oldWaste, newWaste));
                    _store.Save();
                    WriteJson(ctx, 200, new Dictionary<string, object> { { "log", log } });
                }
                return;
            }

            // Production Assistant & Dispatch
            if (path == "/api/dispatch/queue" && method == "GET")
            {
                lock (_store.SyncRoot)
                {
                    WriteJson(ctx, 200, new Dictionary<string, object> {
                        { "confirmedWorkOrders", _store.Db.WorkOrders.FindAll(w => w.Status == "CONFIRMED") },
                        { "pos", _store.Db.PurchaseOrders },
                        { "dispatches", _store.Db.Dispatches },
                        { "finishedStock", _store.Db.FinishedStock }
                    });
                }
                return;
            }
            if (path == "/api/dispatch/confirm" && method == "POST")
            {
                if (!HasAny(me, "ALL", "DISPATCH", "PROD_HEAD")) { WriteJson(ctx, 403, Err("Access denied")); return; }
                var b = ReadJsonBody(ctx);
                lock (_store.SyncRoot)
                {
                    int poId = GetInt(b, "poId");
                    int lineId = GetInt(b, "poLineItemId");
                    int qty = GetInt(b, "dispatchedQty");
                    string vehicle = GetStr(b, "vehicleNo");
                    PurchaseOrder po = null;
                    PoLineItem line = null;
                    foreach (var p in _store.Db.PurchaseOrders)
                    {
                        if (p.Id == poId) { po = p; foreach (var l in p.Items) if (l.Id == lineId) line = l; }
                    }
                    if (po == null || line == null || qty <= 0) { WriteJson(ctx, 400, Err("Valid PO item & dispatch qty required")); return; }

                    ItemMaster item = FindItem(line.ItemId);
                    string finStage = (item != null && item.Category == "PAD") ? "PAD" : "BOX";
                    _store.AdjustStock(finStage, line.ItemName, line.ItemId, -qty, "DISPATCH", po.PoNumber, me.Name);

                    line.DispatchedQty += qty;
                    bool allDone = true;
                    foreach (var l in po.Items) if (l.DispatchedQty < l.OrderedQty) allDone = false;
                    po.Status = allDone ? "COMPLETED" : "PARTIAL";

                    var disp = new DispatchRecord
                    {
                        Id = _store.NextSeq(),
                        DispatchNo = "DC/" + DateTime.Now.ToString("MMdd") + "/" + _store.NextSeq(),
                        PoId = po.Id,
                        PoNumber = po.PoNumber,
                        PoLineItemId = line.Id,
                        WorkOrderId = GetInt(b, "workOrderId") > 0 ? (int?)GetInt(b, "workOrderId") : null,
                        ItemId = line.ItemId,
                        ItemName = line.ItemName,
                        CustomerId = po.CustomerId,
                        CustomerName = po.CustomerName,
                        DispatchedQty = qty,
                        VehicleNo = vehicle,
                        DispatchDate = _store.TodayStr(),
                        OrderType = po.OrderType,
                        ConfirmedByPaName = me.Name,
                        ForwardedToAccountsAt = _store.NowStr(),
                        BillingStatus = "PENDING"
                    };
                    _store.Db.Dispatches.Insert(0, disp);
                    _store.AddAudit(me.Name, "DISPATCH_CONFIRM", "DISPATCH", disp.Id, string.Format("Dispatched {0} Nos of {1} ({2}) -> Forwarded to Accounts", qty, line.ItemName, disp.DispatchNo));
                    _store.Save();
                    WriteJson(ctx, 200, new Dictionary<string, object> { { "dispatch", disp } });
                }
                return;
            }

            // Accounts Billing
            if (path == "/api/accounts/queue" && method == "GET")
            {
                lock (_store.SyncRoot)
                {
                    WriteJson(ctx, 200, new Dictionary<string, object> {
                        { "pendingDispatches", _store.Db.Dispatches.FindAll(d => d.BillingStatus == "PENDING") },
                        { "allDispatches", _store.Db.Dispatches },
                        { "saleBills", _store.Db.SaleBills }
                    });
                }
                return;
            }
            if (path == "/api/accounts/bill" && method == "POST")
            {
                if (!HasAny(me, "ALL", "ACCOUNTS", "SALE_ENTRY")) { WriteJson(ctx, 403, Err("Access denied")); return; }
                var b = ReadJsonBody(ctx);
                lock (_store.SyncRoot)
                {
                    int dispId = GetInt(b, "dispatchId");
                    DispatchRecord disp = null;
                    foreach (var d in _store.Db.Dispatches) if (d.Id == dispId) { disp = d; break; }
                    if (disp == null) { WriteJson(ctx, 400, Err("Dispatch record not found")); return; }

                    string saleType = string.IsNullOrEmpty(GetStr(b, "saleType")) ? disp.OrderType : GetStr(b, "saleType");
                    string hsn = saleType == "JOB_WORK" ? "998832" : "48191010";
                    double gstRate = saleType == "JOB_WORK" ? 18.0 : 5.0;
                    double rate = GetDouble(b, "rate");
                    if (rate <= 0) rate = saleType == "JOB_WORK" ? 0.50 : 20.0;
                    double sub = Math.Round(disp.DispatchedQty * rate, 2);
                    double cgst = Math.Round(sub * (gstRate / 200.0), 2);
                    double sgst = Math.Round(sub * (gstRate / 200.0), 2);
                    double total = Math.Round(sub + cgst + sgst, 2);

                    var bill = new SaleBill
                    {
                        Id = _store.NextSeq(),
                        InvoiceNo = string.IsNullOrEmpty(GetStr(b, "invoiceNo")) ? ("UPI/" + _store.NextSeq() + "/2627") : GetStr(b, "invoiceNo"),
                        CustomerId = disp.CustomerId,
                        CustomerName = disp.CustomerName,
                        BillDate = _store.TodayStr(),
                        SaleType = saleType,
                        HsnCode = hsn,
                        DispatchId = disp.Id,
                        ItemSummary = disp.ItemName,
                        TotalQty = disp.DispatchedQty,
                        Subtotal = sub,
                        Cgst = cgst,
                        Sgst = sgst,
                        TotalAmount = total,
                        EnteredByName = me.Name,
                        CreatedAt = _store.NowStr()
                    };
                    disp.BillingStatus = "BILLED";
                    _store.Db.SaleBills.Insert(0, bill);
                    _store.AddAudit(me.Name, "SALE_BILL", "SALE_BILL", bill.Id, string.Format("Billed {0} ({1} HSN {2}) Total Rs.{3}", bill.InvoiceNo, saleType, hsn, total));
                    _store.Save();
                    WriteJson(ctx, 200, new Dictionary<string, object> { { "saleBill", bill } });
                }
                return;
            }

            // Stock Manager
            if (path == "/api/stock/overview" && method == "GET")
            {
                lock (_store.SyncRoot)
                {
                    var subUsers = _store.Db.Users.FindAll(u => u.RoleCode == "STOCK_SUBUSER" || u.CreatedByUserId == me.Id);
                    WriteJson(ctx, 200, new Dictionary<string, object> {
                        { "reels", _store.Db.Reels },
                        { "twoPly", _store.Db.SemiFinishedStock.FindAll(s => s.Stage == "2_PLY") },
                        { "paper", _store.Db.SemiFinishedStock.FindAll(s => s.Stage == "PAPER_SHEET") },
                        { "boards", _store.Db.SemiFinishedStock.FindAll(s => s.Stage == "CORRUGATED_BOARD") },
                        { "boxes", _store.Db.FinishedStock.FindAll(s => s.Stage == "BOX") },
                        { "pads", _store.Db.FinishedStock.FindAll(s => s.Stage == "PAD") },
                        { "ledger", _store.Db.StockLedger.GetRange(0, Math.Min(120, _store.Db.StockLedger.Count)) },
                        { "purchaseBills", _store.Db.PurchaseBills },
                        { "saleBills", _store.Db.SaleBills },
                        { "subUsers", SanitizeUsers(subUsers) }
                    });
                }
                return;
            }
            if (path == "/api/stock/ai-parse-bill" && method == "POST")
            {
                if (!HasAny(me, "ALL", "STOCK", "AI_UPLOAD", "PURCHASE_ENTRY")) { WriteJson(ctx, 403, Err("Access denied")); return; }
                var b = ReadJsonBody(ctx);
                string fileName = GetStr(b, "fileName");
                string mimeType = GetStr(b, "mimeType");
                string base64 = GetStr(b, "base64Data");
                string apiKey;
                lock (_store.SyncRoot) { apiKey = _store.Db.Settings.GeminiApiKey; }
                var parsed = AiBillParser.ParsePurchaseDocument(fileName, mimeType, base64, apiKey);
                WriteJson(ctx, 200, parsed);
                return;
            }
            if (path == "/api/stock/purchase" && method == "POST")
            {
                if (!HasAny(me, "ALL", "STOCK", "PURCHASE_ENTRY")) { WriteJson(ctx, 403, Err("Access denied")); return; }
                var b = ReadJsonBody(ctx);
                lock (_store.SyncRoot)
                {
                    string billType = string.IsNullOrEmpty(GetStr(b, "billType")) ? "REEL" : GetStr(b, "billType");
                    string suppName = GetStr(b, "supplierName");
                    int suppId = GetInt(b, "supplierId");
                    Party supp = FindParty(suppId);
                    if (supp != null) suppName = supp.Name;
                    if (string.IsNullOrEmpty(suppName)) suppName = "Paper Supplier";

                    var bill = new PurchaseBill
                    {
                        Id = _store.NextSeq(),
                        BillType = billType,
                        SupplierId = suppId,
                        SupplierName = suppName,
                        InvoiceNo = string.IsNullOrEmpty(GetStr(b, "invoiceNo")) ? ("INV-" + _store.NextSeq()) : GetStr(b, "invoiceNo"),
                        DcNo = GetStr(b, "dcNo"),
                        BillDate = string.IsNullOrEmpty(GetStr(b, "billDate")) ? _store.TodayStr() : GetStr(b, "billDate"),
                        VehicleNo = GetStr(b, "vehicleNo"),
                        Cgst = GetDouble(b, "cgst"),
                        Sgst = GetDouble(b, "sgst"),
                        TotalAmount = GetDouble(b, "totalAmount"),
                        EntryMode = string.IsNullOrEmpty(GetStr(b, "entryMode")) ? "MANUAL" : GetStr(b, "entryMode"),
                        EnteredByName = me.Name,
                        CreatedAt = _store.NowStr()
                    };

                    var linesObj = b.ContainsKey("lines") ? b["lines"] as System.Collections.IEnumerable : null;
                    double sub = 0;
                    if (linesObj != null)
                    {
                        foreach (var o in linesObj)
                        {
                            var ld = o as Dictionary<string, object>;
                            if (ld == null) continue;
                            var line = new PurchaseBillLine
                            {
                                Description = GetStr(ld, "description"),
                                ReelNo = GetStr(ld, "reelNo"),
                                Gsm = GetInt(ld, "gsm"),
                                DeckleCm = GetDouble(ld, "deckleCm"),
                                Bf = GetInt(ld, "bf"),
                                Qty = GetDouble(ld, "qty"),
                                Unit = string.IsNullOrEmpty(GetStr(ld, "unit")) ? (billType == "REEL" ? "KG" : "NOS") : GetStr(ld, "unit"),
                                Rate = GetDouble(ld, "rate"),
                                Amount = GetDouble(ld, "amount")
                            };
                            if (line.Amount <= 0) line.Amount = Math.Round(line.Qty * line.Rate, 2);
                            sub += line.Amount;
                            bill.Lines.Add(line);

                            if (billType == "REEL" && line.Qty > 0)
                            {
                                var r = new ReelItem
                                {
                                    Id = _store.NextSeq(),
                                    ReelNo = string.IsNullOrEmpty(line.ReelNo) ? _store.NextSeq().ToString() : line.ReelNo,
                                    Particulars = line.Description,
                                    Gsm = line.Gsm > 0 ? line.Gsm : 140,
                                    DeckleCm = line.DeckleCm > 0 ? line.DeckleCm : 100,
                                    Bf = line.Bf > 0 ? line.Bf : 18,
                                    Grade = "Bf",
                                    InitialWeightKg = line.Qty,
                                    CurrentWeightKg = line.Qty,
                                    RatePerKg = line.Rate,
                                    Value = line.Amount,
                                    IsBitReel = false,
                                    Status = "AVAILABLE",
                                    PurchaseBillId = bill.Id
                                };
                                _store.Db.Reels.Insert(0, r);
                                _store.AddLedger("REEL", "Reel " + r.ReelNo + " (" + r.Particulars + ")", "PURCHASE", r.CurrentWeightKg, r.CurrentWeightKg, bill.InvoiceNo, me.Name);
                            }
                            else if (billType == "READY_BOARD" && line.Qty > 0)
                            {
                                _store.AdjustStock("CORRUGATED_BOARD", line.Description, null, (int)Math.Round(line.Qty), "PURCHASE", bill.InvoiceNo, me.Name);
                            }
                        }
                    }
                    bill.Subtotal = Math.Round(sub, 2);
                    if (bill.TotalAmount <= 0) bill.TotalAmount = Math.Round(sub + bill.Cgst + bill.Sgst, 2);
                    _store.Db.PurchaseBills.Insert(0, bill);
                    _store.AddAudit(me.Name, "PURCHASE_ENTRY", "PURCHASE_BILL", bill.Id, string.Format("{0} Purchase {1} ({2} lines) Rs.{3}", bill.EntryMode, bill.InvoiceNo, bill.Lines.Count, bill.TotalAmount));
                    _store.Save();
                    WriteJson(ctx, 200, new Dictionary<string, object> { { "bill", bill } });
                }
                return;
            }
            if (path == "/api/stock/sale" && method == "POST")
            {
                if (!HasAny(me, "ALL", "STOCK", "SALE_ENTRY", "ACCOUNTS")) { WriteJson(ctx, 403, Err("Access denied")); return; }
                var b = ReadJsonBody(ctx);
                lock (_store.SyncRoot)
                {
                    string stage = string.IsNullOrEmpty(GetStr(b, "stage")) ? "BOX" : GetStr(b, "stage");
                    string itemName = GetStr(b, "itemName");
                    int qty = GetInt(b, "qty");
                    double rate = GetDouble(b, "rate");
                    string saleType = string.IsNullOrEmpty(GetStr(b, "saleType")) ? "REGULAR" : GetStr(b, "saleType");
                    string custName = GetStr(b, "customerName");
                    if (string.IsNullOrEmpty(itemName) || qty <= 0) { WriteJson(ctx, 400, Err("Item and qty > 0 required")); return; }

                    _store.AdjustStock(stage, itemName, null, -qty, "SALE", "DIRECT-SALE", me.Name);
                    double gst = saleType == "JOB_WORK" ? 18.0 : 5.0;
                    double sub = Math.Round(qty * rate, 2);
                    double cgst = Math.Round(sub * (gst / 200.0), 2);
                    var bill = new SaleBill
                    {
                        Id = _store.NextSeq(),
                        InvoiceNo = string.IsNullOrEmpty(GetStr(b, "invoiceNo")) ? ("UPI/" + _store.NextSeq() + "/2627") : GetStr(b, "invoiceNo"),
                        CustomerName = string.IsNullOrEmpty(custName) ? "Walk-in / Direct Customer" : custName,
                        BillDate = _store.TodayStr(),
                        SaleType = saleType,
                        HsnCode = saleType == "JOB_WORK" ? "998832" : "48191010",
                        ItemSummary = itemName,
                        TotalQty = qty,
                        Subtotal = sub,
                        Cgst = cgst,
                        Sgst = cgst,
                        TotalAmount = Math.Round(sub + cgst + cgst, 2),
                        EnteredByName = me.Name,
                        CreatedAt = _store.NowStr()
                    };
                    _store.Db.SaleBills.Insert(0, bill);
                    _store.AddAudit(me.Name, "DIRECT_SALE", "SALE_BILL", bill.Id, string.Format("Sale {0}: {1} x {2}", bill.InvoiceNo, itemName, qty));
                    _store.Save();
                    WriteJson(ctx, 200, new Dictionary<string, object> { { "saleBill", bill } });
                }
                return;
            }
            if (path == "/api/stock/reconcile" && method == "POST")
            {
                if (!HasAny(me, "ALL", "STOCK")) { WriteJson(ctx, 403, Err("Access denied")); return; }
                var b = ReadJsonBody(ctx);
                lock (_store.SyncRoot)
                {
                    string stage = GetStr(b, "stage");
                    string itemName = GetStr(b, "itemName");
                    int newQty = GetInt(b, "physicalQty");
                    int cur = FindStockQty(stage, itemName, null);
                    int delta = newQty - cur;
                    var updated = _store.AdjustStock(stage, itemName, null, delta, "ADJUST", "PHYSICAL-CHECK", me.Name);
                    _store.AddAudit(me.Name, "STOCK_RECONCILE", stage, updated.Id, string.Format("{0}: {1} -> {2} (Reason: {3})", itemName, cur, newQty, GetStr(b, "reason")));
                    _store.Save();
                    WriteJson(ctx, 200, new Dictionary<string, object> { { "stock", updated } });
                }
                return;
            }
            if (path == "/api/stock/subusers" && method == "POST")
            {
                if (!HasAny(me, "ALL", "STOCK", "ADD_PEOPLE")) { WriteJson(ctx, 403, Err("Only Stock Manager or Owner can add stock entry people.")); return; }
                var b = ReadJsonBody(ctx);
                lock (_store.SyncRoot)
                {
                    string uname = GetStr(b, "username").Trim();
                    string name = GetStr(b, "name").Trim();
                    string pin = GetStr(b, "pin").Trim();
                    if (string.IsNullOrEmpty(uname) || string.IsNullOrEmpty(name) || string.IsNullOrEmpty(pin))
                    {
                        WriteJson(ctx, 400, Err("Name, username and PIN are required"));
                        return;
                    }
                    foreach (var ex in _store.Db.Users)
                    {
                        if (string.Equals(ex.Username, uname, StringComparison.OrdinalIgnoreCase))
                        {
                            WriteJson(ctx, 400, Err("Username already exists"));
                            return;
                        }
                    }
                    var u = new UserAccount
                    {
                        Id = _store.NextSeq(),
                        Name = name,
                        Username = uname,
                        Pin = pin,
                        RoleCode = "STOCK_SUBUSER",
                        RoleName = "Stock Assistant (Delegated)",
                        Permissions = new List<string> { "PURCHASE_ENTRY", "SALE_ENTRY", "AI_UPLOAD", "STOCK_VIEW" },
                        CreatedByUserId = me.Id,
                        IsActive = true,
                        CreatedAt = _store.NowStr()
                    };
                    _store.Db.Users.Add(u);
                    _store.AddAudit(me.Name, "ADD_PEOPLE", "USER", u.Id, "Stock Manager added delegated entry user: " + u.Name + " (" + u.Username + ")");
                    _store.Save();
                    WriteJson(ctx, 200, new Dictionary<string, object> { { "user", SanitizeUser(u) } });
                }
                return;
            }

            // Admin & Edit Requests
            if (path == "/api/admin/overview" && method == "GET")
            {
                if (!HasAny(me, "ALL", "ADMIN_PANEL")) { WriteJson(ctx, 403, Err("Owner/Admin only")); return; }
                lock (_store.SyncRoot)
                {
                    WriteJson(ctx, 200, new Dictionary<string, object> {
                        { "users", SanitizeUsers(_store.Db.Users) },
                        { "settings", SafeSettings() },
                        { "editRequests", _store.Db.EditRequests },
                        { "auditLogs", _store.Db.AuditLogs.GetRange(0, Math.Min(150, _store.Db.AuditLogs.Count)) }
                    });
                }
                return;
            }
            if (path == "/api/admin/settings" && method == "PUT")
            {
                if (!HasAny(me, "ALL", "ADMIN_PANEL")) { WriteJson(ctx, 403, Err("Owner/Admin only")); return; }
                var b = ReadJsonBody(ctx);
                lock (_store.SyncRoot)
                {
                    int days = GetInt(b, "editWindowDays");
                    double waste = GetDouble(b, "wasteAlertPct");
                    string apiKey = GetStr(b, "geminiApiKey");
                    if (days >= 0) _store.Db.Settings.EditWindowDays = days;
                    if (waste > 0) _store.Db.Settings.WasteAlertPct = waste;
                    if (b.ContainsKey("geminiApiKey") && apiKey != "********") _store.Db.Settings.GeminiApiKey = apiKey;
                    _store.AddAudit(me.Name, "UPDATE_SETTINGS", "SETTINGS", 1, string.Format("EditWindow={0}d, WasteAlert={1}%", _store.Db.Settings.EditWindowDays, _store.Db.Settings.WasteAlertPct));
                    _store.Save();
                    WriteJson(ctx, 200, new Dictionary<string, object> { { "settings", SafeSettings() } });
                }
                return;
            }
            if (path == "/api/admin/users" && method == "POST")
            {
                if (!HasAny(me, "ALL", "ADMIN_PANEL")) { WriteJson(ctx, 403, Err("Owner/Admin only")); return; }
                var b = ReadJsonBody(ctx);
                lock (_store.SyncRoot)
                {
                    string uname = GetStr(b, "username").Trim();
                    string name = GetStr(b, "name").Trim();
                    string pin = GetStr(b, "pin").Trim();
                    string roleCode = GetStr(b, "roleCode");
                    string roleName = GetStr(b, "roleName");
                    if (string.IsNullOrEmpty(uname) || string.IsNullOrEmpty(name)) { WriteJson(ctx, 400, Err("Name and username required")); return; }
                    var perms = new List<string>();
                    var pArr = b.ContainsKey("permissions") ? b["permissions"] as System.Collections.IEnumerable : null;
                    if (pArr != null) foreach (var o in pArr) perms.Add(Convert.ToString(o));

                    var u = new UserAccount
                    {
                        Id = _store.NextSeq(),
                        Name = name,
                        Username = uname,
                        Pin = string.IsNullOrEmpty(pin) ? "1234" : pin,
                        RoleCode = string.IsNullOrEmpty(roleCode) ? "OP_CORRUGATION" : roleCode,
                        RoleName = string.IsNullOrEmpty(roleName) ? roleCode : roleName,
                        Permissions = perms,
                        IsActive = true,
                        CreatedAt = _store.NowStr()
                    };
                    _store.Db.Users.Add(u);
                    _store.AddAudit(me.Name, "CREATE_USER", "USER", u.Id, "Created user " + u.Name + " (" + u.RoleCode + ")");
                    _store.Save();
                    WriteJson(ctx, 200, new Dictionary<string, object> { { "user", SanitizeUser(u) } });
                }
                return;
            }
            if (path == "/api/admin/users/permissions" && method == "PUT")
            {
                if (!HasAny(me, "ALL", "ADMIN_PANEL")) { WriteJson(ctx, 403, Err("Owner/Admin only")); return; }
                var b = ReadJsonBody(ctx);
                lock (_store.SyncRoot)
                {
                    int uid = GetInt(b, "userId");
                    UserAccount target = null;
                    foreach (var u in _store.Db.Users) if (u.Id == uid) { target = u; break; }
                    if (target == null) { WriteJson(ctx, 404, Err("User not found")); return; }
                    if (b.ContainsKey("isActive")) target.IsActive = GetBool(b, "isActive");
                    if (b.ContainsKey("permissions"))
                    {
                        var perms = new List<string>();
                        var pArr = b["permissions"] as System.Collections.IEnumerable;
                        if (pArr != null) foreach (var o in pArr) perms.Add(Convert.ToString(o));
                        target.Permissions = perms;
                    }
                    _store.AddAudit(me.Name, "UPDATE_PERMS", "USER", target.Id, string.Format("Updated {0} active={1} perms=[{2}]", target.Username, target.IsActive, string.Join(",", target.Permissions)));
                    _store.Save();
                    WriteJson(ctx, 200, new Dictionary<string, object> { { "user", SanitizeUser(target) } });
                }
                return;
            }
            if (path == "/api/admin/edit-requests" && method == "POST")
            {
                var b = ReadJsonBody(ctx);
                lock (_store.SyncRoot)
                {
                    var req = new EditRequest
                    {
                        Id = _store.NextSeq(),
                        TargetType = string.IsNullOrEmpty(GetStr(b, "targetType")) ? "MACHINE_LOG" : GetStr(b, "targetType"),
                        RecordId = GetInt(b, "recordId"),
                        RequestedById = me.Id,
                        RequestedByName = me.Name,
                        Reason = GetStr(b, "reason"),
                        NewOutputQty = GetInt(b, "newOutputQty"),
                        NewWasteQty = GetInt(b, "newWasteQty"),
                        Status = "PENDING",
                        CreatedAt = _store.NowStr()
                    };
                    _store.Db.EditRequests.Insert(0, req);
                    _store.AddAudit(me.Name, "EDIT_REQUEST", "EDIT_REQUEST", req.Id, "Requested edit on log #" + req.RecordId + ": " + req.Reason);
                    _store.Save();
                    WriteJson(ctx, 200, new Dictionary<string, object> { { "editRequest", req } });
                }
                return;
            }
            if (path == "/api/admin/edit-requests/resolve" && method == "POST")
            {
                if (!HasAny(me, "ALL", "ADMIN_PANEL")) { WriteJson(ctx, 403, Err("Owner/Admin only")); return; }
                var b = ReadJsonBody(ctx);
                lock (_store.SyncRoot)
                {
                    int reqId = GetInt(b, "requestId");
                    string decision = GetStr(b, "decision"); // APPROVED / REJECTED
                    EditRequest req = null;
                    foreach (var r in _store.Db.EditRequests) if (r.Id == reqId) { req = r; break; }
                    if (req == null) { WriteJson(ctx, 404, Err("Edit request not found")); return; }
                    req.Status = decision == "APPROVED" ? "APPROVED" : "REJECTED";
                    req.ReviewedByName = me.Name;
                    if (req.Status == "APPROVED")
                    {
                        foreach (var l in _store.Db.MachineLogs)
                        {
                            if (l.Id == req.RecordId)
                            {
                                l.OutputQty = req.NewOutputQty;
                                l.WasteQty = req.NewWasteQty;
                                break;
                            }
                        }
                    }
                    _store.AddAudit(me.Name, "RESOLVE_EDIT_REQ", "EDIT_REQUEST", req.Id, req.Status + " edit request #" + req.Id);
                    _store.Save();
                    WriteJson(ctx, 200, new Dictionary<string, object> { { "editRequest", req } });
                }
                return;
            }

            WriteJson(ctx, 404, Err("API route not found: " + path));
        }

        private Dictionary<string, object> BuildProgressSnapshot()
        {
            lock (_store.SyncRoot)
            {
                int pendingPOs = 0, totalOrdered = 0, totalProduced = 0, totalDispatched = 0;
                foreach (var po in _store.Db.PurchaseOrders)
                {
                    if (po.Status != "COMPLETED") pendingPOs++;
                    foreach (var l in po.Items)
                    {
                        totalOrdered += l.OrderedQty;
                        totalProduced += l.ProducedQty;
                        totalDispatched += l.DispatchedQty;
                    }
                }
                var stageCounts = new Dictionary<string, int>
                {
                    { "CORRUGATION", 0 }, { "PASTING", 0 }, { "ROTARY", 0 }, { "PRINTING", 0 },
                    { "SLOTTING", 0 }, { "DIE_CUTTING", 0 }, { "PINNING", 0 }, { "HAND_GLUING", 0 },
                    { "FINAL_CONFIRM", 0 }, { "COMPLETED", 0 }
                };
                foreach (var wo in _store.Db.WorkOrders)
                {
                    if (stageCounts.ContainsKey(wo.CurrentStage)) stageCounts[wo.CurrentStage]++;
                }
                double totalReelKg = 0;
                int bitReelCount = 0;
                foreach (var r in _store.Db.Reels)
                {
                    if (r.Status == "AVAILABLE")
                    {
                        totalReelKg += r.CurrentWeightKg;
                        if (r.IsBitReel) bitReelCount++;
                    }
                }
                int wasteAlerts = 0;
                foreach (var m in _store.Db.MachineLogs) if (m.HighWasteAlert) wasteAlerts++;
                int pendingBilling = 0;
                foreach (var d in _store.Db.Dispatches) if (d.BillingStatus == "PENDING") pendingBilling++;
                int pendingEditReqs = 0;
                foreach (var er in _store.Db.EditRequests) if (er.Status == "PENDING") pendingEditReqs++;

                return new Dictionary<string, object>
                {
                    { "pendingPOs", pendingPOs },
                    { "totalOrdered", totalOrdered },
                    { "totalProduced", totalProduced },
                    { "totalDispatched", totalDispatched },
                    { "stageQueueCounts", stageCounts },
                    { "totalReelKg", Math.Round(totalReelKg, 1) },
                    { "bitReelCount", bitReelCount },
                    { "wasteAlerts", wasteAlerts },
                    { "pendingBilling", pendingBilling },
                    { "pendingEditRequests", pendingEditReqs },
                    { "activeWorkOrders", _store.Db.WorkOrders.FindAll(w => w.Status != "CONFIRMED").Count }
                };
            }
        }

        private List<ReelItem> SuggestReelsForItem(ItemMaster item)
        {
            var matches = new List<ReelItem>();
            double targetDeckle = item != null ? item.DeckleCm : 0;
            int targetGsm = item != null ? item.DefaultGsm : 0;
            int targetBf = item != null ? item.DefaultBf : 0;

            foreach (var r in _store.Db.Reels)
            {
                if (r.Status != "AVAILABLE" || r.CurrentWeightKg <= 0) continue;
                bool deckleOk = targetDeckle <= 0 || Math.Abs(r.DeckleCm - targetDeckle) <= 5.0;
                if (deckleOk) matches.Add(r);
            }

            matches.Sort(delegate (ReelItem a, ReelItem b)
            {
                // 1. Bit reels FIRST so partial reels get cleared!
                if (a.IsBitReel != b.IsBitReel) return a.IsBitReel ? -1 : 1;
                // 2. Exact Deckle + GSM + BF match score
                int scoreA = (Math.Abs(a.DeckleCm - targetDeckle) < 0.6 ? 4 : 0) + (a.Gsm == targetGsm ? 2 : 0) + (a.Bf == targetBf ? 1 : 0);
                int scoreB = (Math.Abs(b.DeckleCm - targetDeckle) < 0.6 ? 4 : 0) + (b.Gsm == targetGsm ? 2 : 0) + (b.Bf == targetBf ? 1 : 0);
                if (scoreA != scoreB) return scoreB.CompareTo(scoreA);
                return a.CurrentWeightKg.CompareTo(b.CurrentWeightKg);
            });

            if (matches.Count > 12) matches = matches.GetRange(0, 12);
            return matches;
        }

        private void AdvanceWorkOrderStage(WorkOrder wo)
        {
            string next = NextAfter(wo.MachineRoute, wo.CurrentStage);
            if (string.IsNullOrEmpty(next))
            {
                wo.CurrentStage = "FINAL_CONFIRM";
                wo.Status = "AWAITING_FINAL_CONFIRM";
            }
            else
            {
                wo.CurrentStage = next;
            }
        }

        private string NextAfter(List<string> route, string current)
        {
            if (route == null || route.Count == 0) return "";
            int idx = route.IndexOf(current);
            if (idx >= 0 && idx + 1 < route.Count) return route[idx + 1];
            return "";
        }

        private int FindLastStageOutput(int woId, int fallback)
        {
            foreach (var l in _store.Db.MachineLogs) if (l.WorkOrderId == woId && l.OutputQty > 0) return l.OutputQty;
            foreach (var c in _store.Db.CorrugationLogs) if (c.WorkOrderId == woId && c.TwoPlyQty > 0) return c.TwoPlyQty;
            return fallback;
        }

        private int FindStockQty(string stage, string itemName, int? itemId)
        {
            var list = (stage == "BOX" || stage == "PAD") ? _store.Db.FinishedStock : _store.Db.SemiFinishedStock;
            foreach (var s in list)
            {
                if (s.Stage == stage && ((itemId.HasValue && s.ItemId == itemId.Value) || string.Equals(s.ItemName, itemName, StringComparison.OrdinalIgnoreCase)))
                    return s.Qty;
            }
            return 0;
        }

        private Party FindParty(int id)
        {
            foreach (var p in _store.Db.Parties) if (p.Id == id) return p;
            return null;
        }

        private ItemMaster FindItem(int id)
        {
            foreach (var i in _store.Db.Items) if (i.Id == id) return i;
            return null;
        }

        private WorkOrder FindWo(int id)
        {
            foreach (var w in _store.Db.WorkOrders) if (w.Id == id) return w;
            return null;
        }

        private UserAccount GetAuthUser(SimpleHttpContext ctx)
        {
            string tok = ctx.Headers.ContainsKey("X-Auth-Token") ? ctx.Headers["X-Auth-Token"] : "";
            if (string.IsNullOrEmpty(tok) && ctx.Query.ContainsKey("token")) tok = ctx.Query["token"];
            if (string.IsNullOrEmpty(tok)) return null;
            int uid;
            lock (_sessionLock)
            {
                if (!_sessions.TryGetValue(tok, out uid)) return null;
            }
            lock (_store.SyncRoot)
            {
                foreach (var u in _store.Db.Users) if (u.Id == uid && u.IsActive) return u;
            }
            return null;
        }

        private bool HasAny(UserAccount u, params string[] needed)
        {
            if (u == null) return false;
            if (u.Permissions.Contains("ALL")) return true;
            foreach (var n in needed) if (u.Permissions.Contains(n)) return true;
            return false;
        }

        private Dictionary<string, object> SafeSettings()
        {
            var s = _store.Db.Settings;
            return new Dictionary<string, object>
            {
                { "editWindowDays", s.EditWindowDays },
                { "wasteAlertPct", s.WasteAlertPct },
                { "companyName", s.CompanyName },
                { "companyGstin", s.CompanyGstin },
                { "hasGeminiKey", !string.IsNullOrWhiteSpace(s.GeminiApiKey) }
            };
        }

        private Dictionary<string, object> SanitizeUser(UserAccount u)
        {
            return new Dictionary<string, object>
            {
                { "id", u.Id }, { "name", u.Name }, { "username", u.Username },
                { "roleCode", u.RoleCode }, { "roleName", u.RoleName },
                { "permissions", u.Permissions }, { "isActive", u.IsActive },
                { "createdByUserId", u.CreatedByUserId }, { "createdAt", u.CreatedAt }
            };
        }

        private List<object> SanitizeUsers(List<UserAccount> users)
        {
            var res = new List<object>();
            foreach (var u in users) res.Add(SanitizeUser(u));
            return res;
        }

        private Dictionary<string, object> ReadJsonBody(SimpleHttpContext ctx)
        {
            if (string.IsNullOrWhiteSpace(ctx.BodyText)) return new Dictionary<string, object>();
            return _json.Deserialize<Dictionary<string, object>>(ctx.BodyText) ?? new Dictionary<string, object>();
        }

        private void WriteJson(SimpleHttpContext ctx, int status, object payload)
        {
            string raw = _json.Serialize(payload);
            byte[] bytes = Encoding.UTF8.GetBytes(raw);
            WriteBytes(ctx, status, "application/json; charset=utf-8", bytes, null);
        }

        private void WriteBytes(SimpleHttpContext ctx, int status, string contentType, byte[] bytes, string extraHeader)
        {
            string statusText = status == 200 ? "OK" : status == 400 ? "Bad Request" : status == 401 ? "Unauthorized" : status == 403 ? "Forbidden" : status == 404 ? "Not Found" : "Internal Server Error";
            var sb = new StringBuilder();
            sb.AppendFormat("HTTP/1.1 {0} {1}\r\n", status, statusText);
            sb.AppendFormat("Content-Type: {0}\r\n", contentType);
            sb.AppendFormat("Content-Length: {0}\r\n", bytes.Length);
            sb.Append("Cache-Control: no-store\r\n");
            sb.Append("Connection: close\r\n");
            if (!string.IsNullOrEmpty(extraHeader)) sb.Append(extraHeader + "\r\n");
            sb.Append("\r\n");
            byte[] head = Encoding.ASCII.GetBytes(sb.ToString());
            ctx.Stream.Write(head, 0, head.Length);
            if (bytes.Length > 0) ctx.Stream.Write(bytes, 0, bytes.Length);
            ctx.Stream.Flush();
            ctx.Responded = true;
        }

        private Dictionary<string, object> Err(string msg)
        {
            return new Dictionary<string, object> { { "error", msg } };
        }

        private string GetStr(Dictionary<string, object> d, string k)
        {
            if (d == null || !d.ContainsKey(k) || d[k] == null) return "";
            return Convert.ToString(d[k]);
        }

        private int GetInt(Dictionary<string, object> d, string k)
        {
            double v = GetDouble(d, k);
            return (int)Math.Round(v);
        }

        private double GetDouble(Dictionary<string, object> d, string k)
        {
            string s = GetStr(d, k);
            double v;
            if (double.TryParse(s, NumberStyles.Any, CultureInfo.InvariantCulture, out v)) return v;
            return 0;
        }

        private bool GetBool(Dictionary<string, object> d, string k)
        {
            if (d == null || !d.ContainsKey(k) || d[k] == null) return false;
            if (d[k] is bool) return (bool)d[k];
            bool b;
            bool.TryParse(Convert.ToString(d[k]), out b);
            return b;
        }
    }
}
