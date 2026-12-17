using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;

namespace UnitedERP
{
    public class DataStore
    {
        public readonly object SyncRoot = new object();
        private readonly string _dbPath;
        private readonly string _openingStockPath;
        private readonly JavaScriptSerializer _json;
        public ErpDatabase Db { get; private set; }

        public DataStore(string baseDir)
        {
            string dataDir = Path.Combine(baseDir, "data");
            if (!Directory.Exists(dataDir)) Directory.CreateDirectory(dataDir);
            _dbPath = Path.Combine(dataDir, "erp_db.json");
            _openingStockPath = Path.Combine(dataDir, "opening_stock.json");
            _json = new JavaScriptSerializer();
            _json.MaxJsonLength = int.MaxValue;
            LoadOrSeed();
        }

        public int NextSeq()
        {
            Db.NextId++;
            return Db.NextId;
        }

        public string NowStr()
        {
            return DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss");
        }

        public string TodayStr()
        {
            return DateTime.Now.ToString("yyyy-MM-dd");
        }

        public void Save()
        {
            string tmp = _dbPath + ".tmp";
            string raw = _json.Serialize(Db);
            File.WriteAllText(tmp, raw, Encoding.UTF8);
            if (File.Exists(_dbPath))
            {
                File.Copy(tmp, _dbPath, true);
                File.Delete(tmp);
            }
            else
            {
                File.Move(tmp, _dbPath);
            }
        }

        public void AddAudit(string userName, string action, string entityType, int entityId, string details)
        {
            Db.AuditLogs.Insert(0, new AuditLog
            {
                Id = NextSeq(),
                UserName = userName,
                Action = action,
                EntityType = entityType,
                EntityId = entityId,
                Details = details,
                CreatedAt = NowStr()
            });
            if (Db.AuditLogs.Count > 1000)
            {
                Db.AuditLogs.RemoveRange(1000, Db.AuditLogs.Count - 1000);
            }
        }

        public void AddLedger(string category, string refLabel, string txnType, double delta, double balanceAfter, string sourceRef, string userName)
        {
            Db.StockLedger.Insert(0, new StockLedgerEntry
            {
                Id = NextSeq(),
                StockCategory = category,
                RefLabel = refLabel,
                TxnType = txnType,
                QtyDelta = delta,
                BalanceAfter = balanceAfter,
                SourceRef = sourceRef,
                CreatedByName = userName,
                CreatedAt = NowStr()
            });
            if (Db.StockLedger.Count > 2000)
            {
                Db.StockLedger.RemoveRange(2000, Db.StockLedger.Count - 2000);
            }
        }

        public StockEntry AdjustStock(string stage, string itemName, int? itemId, int delta, string txnType, string sourceRef, string userName)
        {
            bool isFinished = (stage == "BOX" || stage == "PAD");
            List<StockEntry> list = isFinished ? Db.FinishedStock : Db.SemiFinishedStock;
            StockEntry entry = null;
            for (int i = 0; i < list.Count; i++)
            {
                if (list[i].Stage == stage &&
                    ((itemId.HasValue && list[i].ItemId == itemId.Value) ||
                     string.Equals(list[i].ItemName, itemName, StringComparison.OrdinalIgnoreCase)))
                {
                    entry = list[i];
                    break;
                }
            }
            if (entry == null)
            {
                entry = new StockEntry
                {
                    Id = NextSeq(),
                    ItemName = itemName,
                    ItemId = itemId,
                    Stage = stage,
                    Qty = 0,
                    UpdatedAt = NowStr()
                };
                list.Add(entry);
            }
            entry.Qty = Math.Max(0, entry.Qty + delta);
            entry.UpdatedAt = NowStr();
            AddLedger(stage, itemName, txnType, delta, entry.Qty, sourceRef, userName);
            return entry;
        }

        private void LoadOrSeed()
        {
            if (File.Exists(_dbPath))
            {
                string raw = File.ReadAllText(_dbPath, Encoding.UTF8);
                Db = _json.Deserialize<ErpDatabase>(raw);
                if (Db != null && Db.Users != null && Db.Users.Count > 0)
                {
                    return;
                }
            }

            Db = new ErpDatabase();
            Db.Settings = new SystemSettings
            {
                EditWindowDays = 2,
                WasteAlertPct = 5.0,
                CompanyName = "United Packaging Industries",
                CompanyGstin = "29AAAFU2674G2ZZ",
                GeminiApiKey = ""
            };

            SeedUsers();
            SeedOpeningStock();
            SeedPartiesItemsAndSamplePOs();
            AddAudit("System", "SEED", "DATABASE", 1, "Initial database seeded with opening stock and role accounts.");
            Save();
        }

        private void SeedUsers()
        {
            var specs = new[]
            {
                new { Name = "Krishna (Owner)", User = "owner", Pin = "1234", Code = "OWNER_ADMIN", Role = "Owner / Admin", Perms = new[] { "ALL", "ADMIN_PANEL", "PROD_HEAD", "MACHINES", "DISPATCH", "ACCOUNTS", "STOCK", "EXPORT_EXCEL" } },
                new { Name = "Ramesh (Prod. Head)", User = "prodhead", Pin = "1111", Code = "PRODUCTION_HEAD", Role = "Production Head", Perms = new[] { "PROD_HEAD", "PO_VIEW", "EXECUTE_WO", "CONFIRM_FINAL", "STOCK_VIEW", "EXPORT_EXCEL" } },
                new { Name = "Suresh (Corrugation)", User = "corrugation", Pin = "2222", Code = "OP_CORRUGATION", Role = "Corrugation Operator", Perms = new[] { "MACHINE_CORRUGATION", "REEL_VIEW" } },
                new { Name = "Mahesh (Pasting)", User = "pasting", Pin = "2222", Code = "OP_PASTING", Role = "Pasting Operator", Perms = new[] { "MACHINE_PASTING" } },
                new { Name = "Dinesh (Rotary)", User = "rotary", Pin = "2222", Code = "OP_ROTARY", Role = "Rotary Operator", Perms = new[] { "MACHINE_ROTARY" } },
                new { Name = "Mukesh (Printing)", User = "printing", Pin = "2222", Code = "OP_PRINTING", Role = "Printing Operator", Perms = new[] { "MACHINE_PRINTING" } },
                new { Name = "Rajesh (Slotting)", User = "slotting", Pin = "2222", Code = "OP_SLOTTING", Role = "Slotting Operator", Perms = new[] { "MACHINE_SLOTTING" } },
                new { Name = "Naresh (Die Cutting)", User = "diecutting", Pin = "2222", Code = "OP_DIE_CUTTING", Role = "Die Cutting Operator", Perms = new[] { "MACHINE_DIE_CUTTING" } },
                new { Name = "Ganesh (Pinning)", User = "pinning", Pin = "2222", Code = "OP_PINNING", Role = "Pinning Operator", Perms = new[] { "MACHINE_PINNING" } },
                new { Name = "Vikash (Hand Gluing)", User = "handgluing", Pin = "2222", Code = "OP_HAND_GLUING", Role = "Hand Gluing Operator", Perms = new[] { "MACHINE_HAND_GLUING" } },
                new { Name = "Anil (Prod. Assistant)", User = "assistant", Pin = "3333", Code = "PRODUCTION_ASSISTANT", Role = "Production Assistant", Perms = new[] { "DISPATCH", "PO_VIEW", "STOCK_VIEW" } },
                new { Name = "Pooja (Accounts)", User = "accounts", Pin = "4444", Code = "ACCOUNTS", Role = "Accounts & Billing", Perms = new[] { "ACCOUNTS", "PO_VIEW", "EXPORT_EXCEL" } },
                new { Name = "Manoj (Stock Manager)", User = "stock", Pin = "5555", Code = "STOCK_MANAGER", Role = "Stock Manager", Perms = new[] { "STOCK", "PURCHASE_ENTRY", "SALE_ENTRY", "ADD_PEOPLE", "AI_UPLOAD", "EXPORT_EXCEL", "PO_VIEW" } }
            };

            foreach (var s in specs)
            {
                Db.Users.Add(new UserAccount
                {
                    Id = NextSeq(),
                    Name = s.Name,
                    Username = s.User,
                    Pin = s.Pin,
                    RoleCode = s.Code,
                    RoleName = s.Role,
                    Permissions = new List<string>(s.Perms),
                    IsActive = true,
                    CreatedAt = NowStr()
                });
            }
        }

        private void SeedOpeningStock()
        {
            if (!File.Exists(_openingStockPath)) return;
            string raw = File.ReadAllText(_openingStockPath, Encoding.UTF8);
            var sheets = _json.Deserialize<Dictionary<string, List<Dictionary<string, object>>>>(raw);
            if (sheets == null) return;

            // 1. Reel Stock
            if (sheets.ContainsKey("Reel Stock"))
            {
                int curGsm = 180;
                double curDeckle = 100.0;
                int curBf = 18;
                string curGrade = "Bf";
                Regex specRx = new Regex(@"^(\d+)\s*G\s+([\d.]+)\s*cm\s+(\d+)\s*([A-Za-z]+)", RegexOptions.IgnoreCase);

                foreach (var row in sheets["Reel Stock"])
                {
                    string part = GetStr(row, "A").Trim();
                    if (string.IsNullOrEmpty(part) || part == "Particulars" || part == "Grand Total" || part == "Total") continue;
                    if (part.EndsWith("Deckle", StringComparison.OrdinalIgnoreCase)) continue;

                    Match m = specRx.Match(part);
                    if (m.Success)
                    {
                        int.TryParse(m.Groups[1].Value, out curGsm);
                        double.TryParse(m.Groups[2].Value, NumberStyles.Any, CultureInfo.InvariantCulture, out curDeckle);
                        int.TryParse(m.Groups[3].Value, out curBf);
                        curGrade = m.Groups[4].Value;
                        continue;
                    }

                    double qty = GetDouble(row, "B");
                    double rate = GetDouble(row, "C");
                    double val = GetDouble(row, "D");
                    if (qty <= 0) continue;

                    string[] parts = part.Split(new[] { ' ' }, StringSplitOptions.RemoveEmptyEntries);
                    string reelNo = parts.Length > 0 ? parts[parts.Length - 1] : part;
                    bool isBit = part.IndexOf("Bit", StringComparison.OrdinalIgnoreCase) >= 0 || qty < 180;

                    Db.Reels.Add(new ReelItem
                    {
                        Id = NextSeq(),
                        ReelNo = reelNo,
                        Particulars = part,
                        Gsm = curGsm,
                        DeckleCm = curDeckle,
                        Bf = curBf,
                        Grade = curGrade,
                        InitialWeightKg = qty,
                        CurrentWeightKg = qty,
                        RatePerKg = rate,
                        Value = val > 0 ? val : Math.Round(qty * rate, 2),
                        IsBitReel = isBit,
                        Status = "AVAILABLE"
                    });
                }
            }

            ImportSimpleSheet(sheets, "2 Ply Stock", "2_PLY", Db.SemiFinishedStock, "2 Ply Sheets");
            ImportSimpleSheet(sheets, "Paper Stock", "PAPER_SHEET", Db.SemiFinishedStock, "Paper Sheet");
            ImportSimpleSheet(sheets, "Corrugated Board Stock", "CORRUGATED_BOARD", Db.SemiFinishedStock, "Corrugated Boards");
            ImportSimpleSheet(sheets, "Box Stock", "BOX", Db.FinishedStock, "Boxes (Final Items)");
            ImportSimpleSheet(sheets, "Pads Stock", "PAD", Db.FinishedStock, "Pads (Final Items)");
        }

        private void ImportSimpleSheet(Dictionary<string, List<Dictionary<string, object>>> sheets, string sheetName, string stage, List<StockEntry> target, string headerCol)
        {
            if (!sheets.ContainsKey(sheetName)) return;
            foreach (var row in sheets[sheetName])
            {
                string name = GetStr(row, "A").Trim();
                if (string.IsNullOrEmpty(name) || name == headerCol || name == "Total" || name == "Grand Total") continue;
                int qty = (int)Math.Round(GetDouble(row, "B"));
                target.Add(new StockEntry
                {
                    Id = NextSeq(),
                    ItemName = name,
                    Stage = stage,
                    Qty = qty,
                    UpdatedAt = NowStr()
                });
            }
        }

        private void SeedPartiesItemsAndSamplePOs()
        {
            var newRain = new Party { Id = NextSeq(), Name = "New Rain (Bangalore) Paper Agencies Pvt Ltd", PartyType = "SUPPLIER", Gstin = "29AAGCS8351P1ZH", Address = "Jayanagar 7th Block, Bengaluru-560070", StateCode = "29" };
            var andromeda = new Party { Id = NextSeq(), Name = "Andromeda Packaging Private Limited - Unit 2", PartyType = "BOTH", Gstin = "29AABCA4339C1ZZ", Address = "Bidadi Industrial Area, Ramanagar-562109", StateCode = "29" };
            var gemPaints = new Party { Id = NextSeq(), Name = "Gem Paints Pvt Ltd", PartyType = "CUSTOMER", Gstin = "29AABCG1234D1Z5", Address = "Bengaluru, Karnataka", StateCode = "29" };
            var coopoliva = new Party { Id = NextSeq(), Name = "Coopoliva Foods India", PartyType = "CUSTOMER", Gstin = "29AACCC5678E1Z2", Address = "Bengaluru, Karnataka", StateCode = "29" };
            var toyota = new Party { Id = NextSeq(), Name = "Toyota Kirloskar Suppliers", PartyType = "CUSTOMER", Gstin = "29AAACT9876F1Z9", Address = "Bidadi, Karnataka", StateCode = "29" };

            Db.Parties.AddRange(new[] { newRain, andromeda, gemPaints, coopoliva, toyota });

            var itemRecipes = new List<ItemMaster>
            {
                new ItemMaster {
                    Id = NextSeq(), ItemCode = "GEM-4X4", ItemName = "Gem Paint 4X4 Ltr Box", Category = "BOX",
                    CustomerId = gemPaints.Id, Ply = 5, DeckleCm = 70, CuttingSizeCm = 156, BoardSizeLabel = "70x156",
                    UpsPerBoard = 1, DefaultGsm = 150, DefaultBf = 18,
                    MachineRoute = new List<string>{ "CORRUGATION", "PASTING", "ROTARY", "PRINTING", "SLOTTING", "PINNING" },
                    DefaultSaleType = "REGULAR", HsnCode = "48191010", GstRate = 5
                },
                new ItemMaster {
                    Id = NextSeq(), ItemCode = "GEM-8X500", ItemName = "Gem Paint 8X500 Ml Box", Category = "BOX",
                    CustomerId = gemPaints.Id, Ply = 3, DeckleCm = 77, CuttingSizeCm = 112, BoardSizeLabel = "77x112",
                    UpsPerBoard = 2, DefaultGsm = 120, DefaultBf = 18,
                    MachineRoute = new List<string>{ "CORRUGATION", "PASTING", "ROTARY", "PRINTING", "PINNING" },
                    DefaultSaleType = "REGULAR", HsnCode = "48191010", GstRate = 5
                },
                new ItemMaster {
                    Id = NextSeq(), ItemCode = "COOP-720", ItemName = "Coopliva Ghr Salt 720 Ml Box", Category = "BOX",
                    CustomerId = coopoliva.Id, Ply = 3, DeckleCm = 90, CuttingSizeCm = 144, BoardSizeLabel = "90x144",
                    UpsPerBoard = 2, DefaultGsm = 120, DefaultBf = 18,
                    MachineRoute = new List<string>{ "CORRUGATION", "PASTING", "ROTARY", "HAND_GLUING" },
                    DefaultSaleType = "REGULAR", HsnCode = "48191010", GstRate = 5
                },
                new ItemMaster {
                    Id = NextSeq(), ItemCode = "COOP-1415", ItemName = "Coopliva Ghr Pick 1415 Ml Box", Category = "BOX",
                    CustomerId = coopoliva.Id, Ply = 3, DeckleCm = 91, CuttingSizeCm = 135, BoardSizeLabel = "91x135",
                    UpsPerBoard = 1, DefaultGsm = 140, DefaultBf = 18,
                    MachineRoute = new List<string>{ "CORRUGATION", "PASTING", "ROTARY", "HAND_GLUING" },
                    DefaultSaleType = "REGULAR", HsnCode = "48191010", GstRate = 5
                },
                new ItemMaster {
                    Id = NextSeq(), ItemCode = "PAD-1102", ItemName = "1102 Pad", Category = "PAD",
                    CustomerId = andromeda.Id, Ply = 5, DeckleCm = 95, CuttingSizeCm = 116, BoardSizeLabel = "95x116",
                    UpsPerBoard = 1, DefaultGsm = 150, DefaultBf = 18,
                    MachineRoute = new List<string>{ "CORRUGATION", "PASTING", "DIE_CUTTING", "PINNING" },
                    DefaultSaleType = "REGULAR", HsnCode = "48191010", GstRate = 5
                },
                new ItemMaster {
                    Id = NextSeq(), ItemCode = "JW-629", ItemName = "Toyota 629 (Job Work)", Category = "BOX",
                    CustomerId = andromeda.Id, Ply = 3, DeckleCm = 90, CuttingSizeCm = 144, BoardSizeLabel = "90x144",
                    UpsPerBoard = 1, DefaultGsm = 120, DefaultBf = 18,
                    MachineRoute = new List<string>{ "ROTARY", "HAND_GLUING" },
                    DefaultSaleType = "JOB_WORK", HsnCode = "998832", GstRate = 18
                }
            };
            Db.Items.AddRange(itemRecipes);

            // Sample POs ready for Production Head
            var po1 = new PurchaseOrder
            {
                Id = NextSeq(),
                PoNumber = "PO/GEM/2627/014",
                CustomerId = gemPaints.Id,
                CustomerName = gemPaints.Name,
                PoDate = TodayStr(),
                DueDate = DateTime.Now.AddDays(3).ToString("yyyy-MM-dd"),
                OrderType = "REGULAR",
                Status = "OPEN"
            };
            po1.Items.Add(new PoLineItem { Id = NextSeq(), PoId = po1.Id, ItemId = itemRecipes[0].Id, ItemName = itemRecipes[0].ItemName, OrderedQty = 1500, Rate = 32.50, ProducedQty = 0, DispatchedQty = 0 });
            po1.Items.Add(new PoLineItem { Id = NextSeq(), PoId = po1.Id, ItemId = itemRecipes[1].Id, ItemName = itemRecipes[1].ItemName, OrderedQty = 1000, Rate = 21.00, ProducedQty = 0, DispatchedQty = 0 });

            var po2 = new PurchaseOrder
            {
                Id = NextSeq(),
                PoNumber = "PO/AND/2627/089",
                CustomerId = andromeda.Id,
                CustomerName = andromeda.Name,
                PoDate = TodayStr(),
                DueDate = DateTime.Now.AddDays(2).ToString("yyyy-MM-dd"),
                OrderType = "JOB_WORK",
                Status = "OPEN"
            };
            po2.Items.Add(new PoLineItem { Id = NextSeq(), PoId = po2.Id, ItemId = itemRecipes[5].Id, ItemName = itemRecipes[5].ItemName, OrderedQty = 6000, Rate = 0.50, ProducedQty = 0, DispatchedQty = 0 });

            var po3 = new PurchaseOrder
            {
                Id = NextSeq(),
                PoNumber = "PO/COOP/2627/041",
                CustomerId = coopoliva.Id,
                CustomerName = coopoliva.Name,
                PoDate = TodayStr(),
                DueDate = DateTime.Now.AddDays(4).ToString("yyyy-MM-dd"),
                OrderType = "REGULAR",
                Status = "OPEN"
            };
            po3.Items.Add(new PoLineItem { Id = NextSeq(), PoId = po3.Id, ItemId = itemRecipes[2].Id, ItemName = itemRecipes[2].ItemName, OrderedQty = 4500, Rate = 19.85, ProducedQty = 0, DispatchedQty = 0 });

            Db.PurchaseOrders.AddRange(new[] { po1, po2, po3 });
        }

        private string GetStr(Dictionary<string, object> row, string key)
        {
            if (row == null || !row.ContainsKey(key) || row[key] == null) return "";
            return Convert.ToString(row[key]);
        }

        private double GetDouble(Dictionary<string, object> row, string key)
        {
            string s = GetStr(row, key);
            double v;
            if (double.TryParse(s, NumberStyles.Any, CultureInfo.InvariantCulture, out v)) return v;
            return 0;
        }
    }
}
