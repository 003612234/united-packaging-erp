using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Security;
using System.Text;

namespace UnitedERP
{
    public static class ExcelExporter
    {
        public static byte[] BuildWorkbook(ErpDatabase db)
        {
            var sheets = new List<KeyValuePair<string, List<List<string>>>>();

            // 1. PO Status
            var poRows = new List<List<string>> {
                Row("PO Number", "Customer", "Order Type", "PO Date", "Due Date", "Item Name", "Ordered Qty", "Produced Qty", "Dispatched Qty", "Pending Qty", "Rate", "Status")
            };
            foreach (var po in db.PurchaseOrders)
            {
                foreach (var it in po.Items)
                {
                    int pend = Math.Max(0, it.OrderedQty - it.DispatchedQty);
                    poRows.Add(Row(po.PoNumber, po.CustomerName, po.OrderType, po.PoDate, po.DueDate, it.ItemName,
                        it.OrderedQty.ToString(), it.ProducedQty.ToString(), it.DispatchedQty.ToString(), pend.ToString(),
                        it.Rate.ToString("F2", CultureInfo.InvariantCulture), po.Status));
                }
            }
            sheets.Add(new KeyValuePair<string, List<List<string>>>("PO Status", poRows));

            // 2. Work Orders
            var woRows = new List<List<string>> {
                Row("WO Number", "PO Number", "Item Name", "Customer", "Planned Date", "Target Qty", "Use Ready Board", "Use 2-Ply", "Current Stage", "Status", "Final Confirmed Qty", "Confirmed By", "Confirmed At")
            };
            foreach (var wo in db.WorkOrders)
            {
                woRows.Add(Row(wo.WoNumber, wo.PoNumber, wo.ItemName, wo.CustomerName, wo.PlannedDate, wo.TargetQty.ToString(),
                    wo.UseReadyBoardQty.ToString(), wo.Use2PlyQty.ToString(), wo.CurrentStage, wo.Status,
                    wo.FinalConfirmedQty.ToString(), wo.FinalConfirmedByName ?? "", wo.FinalConfirmedAt ?? ""));
            }
            sheets.Add(new KeyValuePair<string, List<List<string>>>("Work Orders", woRows));

            // 3. Corrugation Logs
            var corrRows = new List<List<string>> {
                Row("Log Date", "WO Number", "Item", "Operator", "Reel No", "GSM", "Deckle cm", "BF", "C.S cm", "Consumed Kg", "Bit Reel Kg", "2 Ply Sheets", "Paper Sheets", "Waste Kg")
            };
            foreach (var c in db.CorrugationLogs)
            {
                corrRows.Add(Row(c.LogDate, c.WoNumber, c.ItemName, c.OperatorName, c.ReelNo, c.Gsm.ToString(),
                    c.DeckleCm.ToString(CultureInfo.InvariantCulture), c.Bf.ToString(), c.CuttingSizeCm.ToString(CultureInfo.InvariantCulture),
                    c.ConsumedWeightKg.ToString("F2", CultureInfo.InvariantCulture), c.BitReelRemainingKg.ToString("F2", CultureInfo.InvariantCulture),
                    c.TwoPlyQty.ToString(), c.PaperSheetQty.ToString(), c.WasteKg.ToString("F2", CultureInfo.InvariantCulture)));
            }
            sheets.Add(new KeyValuePair<string, List<List<string>>>("Corrugation Logs", corrRows));

            // 4. Machine Logs
            var mRows = new List<List<string>> {
                Row("Log Date", "Machine", "WO Number", "Item", "Operator", "Board Size", "Ply", "Input Qty", "Output Qty", "Waste Qty", "High Waste Alert", "Notes")
            };
            foreach (var m in db.MachineLogs)
            {
                mRows.Add(Row(m.LogDate, m.MachineCode, m.WoNumber, m.ItemName, m.OperatorName, m.BoardSize ?? "",
                    m.Ply.ToString(), m.InputQty.ToString(), m.OutputQty.ToString(), m.WasteQty.ToString(),
                    m.HighWasteAlert ? "YES" : "NO", m.Notes ?? ""));
            }
            sheets.Add(new KeyValuePair<string, List<List<string>>>("Machine Logs", mRows));

            // 5. Reel Stock
            var reelRows = new List<List<string>> {
                Row("Reel No", "Particulars", "GSM", "Deckle cm", "BF", "Grade", "Initial Kg", "Current Kg", "Rate/Kg", "Value", "Bit Reel", "Status")
            };
            foreach (var r in db.Reels)
            {
                reelRows.Add(Row(r.ReelNo, r.Particulars, r.Gsm.ToString(), r.DeckleCm.ToString(CultureInfo.InvariantCulture),
                    r.Bf.ToString(), r.Grade, r.InitialWeightKg.ToString("F2", CultureInfo.InvariantCulture),
                    r.CurrentWeightKg.ToString("F2", CultureInfo.InvariantCulture), r.RatePerKg.ToString("F2", CultureInfo.InvariantCulture),
                    r.Value.ToString("F2", CultureInfo.InvariantCulture), r.IsBitReel ? "YES" : "NO", r.Status));
            }
            sheets.Add(new KeyValuePair<string, List<List<string>>>("Reel Stock", reelRows));

            // 6-10. Stock Sheets
            sheets.Add(new KeyValuePair<string, List<List<string>>>("2 Ply Stock", BuildStockRows("2 Ply Sheet", db.SemiFinishedStock, "2_PLY")));
            sheets.Add(new KeyValuePair<string, List<List<string>>>("Paper Stock", BuildStockRows("Paper Sheet", db.SemiFinishedStock, "PAPER_SHEET")));
            sheets.Add(new KeyValuePair<string, List<List<string>>>("Board Stock", BuildStockRows("Corrugated Board", db.SemiFinishedStock, "CORRUGATED_BOARD")));
            sheets.Add(new KeyValuePair<string, List<List<string>>>("Box Stock", BuildStockRows("Box Item", db.FinishedStock, "BOX")));
            sheets.Add(new KeyValuePair<string, List<List<string>>>("Pads Stock", BuildStockRows("Pad Item", db.FinishedStock, "PAD")));

            // 11. Bills
            var billRows = new List<List<string>> {
                Row("Type", "Invoice No", "Party", "Date", "Mode/SaleType", "HSN", "Total Amount", "Entered By")
            };
            foreach (var pb in db.PurchaseBills)
            {
                billRows.Add(Row("PURCHASE-" + pb.BillType, pb.InvoiceNo, pb.SupplierName, pb.BillDate, pb.EntryMode, "-", pb.TotalAmount.ToString("F2", CultureInfo.InvariantCulture), pb.EnteredByName));
            }
            foreach (var sb in db.SaleBills)
            {
                billRows.Add(Row("SALE", sb.InvoiceNo, sb.CustomerName, sb.BillDate, sb.SaleType, sb.HsnCode, sb.TotalAmount.ToString("F2", CultureInfo.InvariantCulture), sb.EnteredByName));
            }
            sheets.Add(new KeyValuePair<string, List<List<string>>>("Purchase & Sale Bills", billRows));

            // 12. Audit Logs
            var audRows = new List<List<string>> { Row("Timestamp", "User", "Action", "Entity", "Entity ID", "Details") };
            foreach (var a in db.AuditLogs)
            {
                audRows.Add(Row(a.CreatedAt, a.UserName, a.Action, a.EntityType, a.EntityId.ToString(), a.Details));
            }
            sheets.Add(new KeyValuePair<string, List<List<string>>>("Audit Logs", audRows));

            using (var ms = new MemoryStream())
            {
                using (var zip = new ZipArchive(ms, ZipArchiveMode.Create, true))
                {
                    WriteEntry(zip, "[Content_Types].xml", BuildContentTypes(sheets.Count));
                    WriteEntry(zip, "_rels/.rels", "<?xml version=\"1.0\" encoding=\"UTF-8\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument\" Target=\"xl/workbook.xml\"/></Relationships>");
                    WriteEntry(zip, "xl/workbook.xml", BuildWorkbookXml(sheets));
                    WriteEntry(zip, "xl/_rels/workbook.xml.rels", BuildWorkbookRels(sheets.Count));
                    for (int i = 0; i < sheets.Count; i++)
                    {
                        WriteEntry(zip, string.Format("xl/worksheets/sheet{0}.xml", i + 1), BuildSheetXml(sheets[i].Value));
                    }
                }
                return ms.ToArray();
            }
        }

        private static List<List<string>> BuildStockRows(string label, List<StockEntry> list, string stage)
        {
            var rows = new List<List<string>> { Row(label, "Qty", "Last Updated") };
            foreach (var s in list)
            {
                if (s.Stage == stage)
                {
                    rows.Add(Row(s.ItemName, s.Qty.ToString(), s.UpdatedAt ?? ""));
                }
            }
            return rows;
        }

        private static List<string> Row(params string[] cols)
        {
            return new List<string>(cols);
        }

        private static void WriteEntry(ZipArchive zip, string path, string content)
        {
            var entry = zip.CreateEntry(path);
            using (var sw = new StreamWriter(entry.Open(), Encoding.UTF8))
            {
                sw.Write(content);
            }
        }

        private static string BuildContentTypes(int count)
        {
            var sb = new StringBuilder();
            sb.Append("<?xml version=\"1.0\" encoding=\"UTF-8\"?>");
            sb.Append("<Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\">");
            sb.Append("<Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/>");
            sb.Append("<Default Extension=\"xml\" ContentType=\"application/xml\"/>");
            sb.Append("<Override PartName=\"/xl/workbook.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml\"/>");
            for (int i = 1; i <= count; i++)
            {
                sb.AppendFormat("<Override PartName=\"/xl/worksheets/sheet{0}.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml\"/>", i);
            }
            sb.Append("</Types>");
            return sb.ToString();
        }

        private static string BuildWorkbookXml(List<KeyValuePair<string, List<List<string>>>> sheets)
        {
            var sb = new StringBuilder();
            sb.Append("<?xml version=\"1.0\" encoding=\"UTF-8\"?>");
            sb.Append("<workbook xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\" xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\"><sheets>");
            for (int i = 0; i < sheets.Count; i++)
            {
                string name = SecurityElement.Escape(sheets[i].Key);
                if (name.Length > 31) name = name.Substring(0, 31);
                sb.AppendFormat("<sheet name=\"{0}\" sheetId=\"{1}\" r:id=\"rId{1}\"/>", name, i + 1);
            }
            sb.Append("</sheets></workbook>");
            return sb.ToString();
        }

        private static string BuildWorkbookRels(int count)
        {
            var sb = new StringBuilder();
            sb.Append("<?xml version=\"1.0\" encoding=\"UTF-8\"?>");
            sb.Append("<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\">");
            for (int i = 1; i <= count; i++)
            {
                sb.AppendFormat("<Relationship Id=\"rId{0}\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet\" Target=\"worksheets/sheet{0}.xml\"/>", i);
            }
            sb.Append("</Relationships>");
            return sb.ToString();
        }

        private static string BuildSheetXml(List<List<string>> rows)
        {
            var sb = new StringBuilder();
            sb.Append("<?xml version=\"1.0\" encoding=\"UTF-8\"?>");
            sb.Append("<worksheet xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\"><sheetData>");
            for (int r = 0; r < rows.Count; r++)
            {
                sb.AppendFormat("<row r=\"{0}\">", r + 1);
                var cols = rows[r];
                for (int c = 0; c < cols.Count; c++)
                {
                    string cellRef = ColName(c) + (r + 1);
                    string val = cols[c] ?? "";
                    double num;
                    if (r > 0 && !string.IsNullOrEmpty(val) && !val.StartsWith("0") &&
                        double.TryParse(val, NumberStyles.Float, CultureInfo.InvariantCulture, out num) &&
                        !double.IsNaN(num) && !double.IsInfinity(num))
                    {
                        sb.AppendFormat("<c r=\"{0}\"><v>{1}</v></c>", cellRef, num.ToString(CultureInfo.InvariantCulture));
                    }
                    else
                    {
                        sb.AppendFormat("<c r=\"{0}\" t=\"inlineStr\"><is><t>{1}</t></is></c>", cellRef, SecurityElement.Escape(val));
                    }
                }
                sb.Append("</row>");
            }
            sb.Append("</sheetData></worksheet>");
            return sb.ToString();
        }

        private static string ColName(int idx)
        {
            string res = "";
            int n = idx;
            while (n >= 0)
            {
                res = (char)('A' + (n % 26)) + res;
                n = (n / 26) - 1;
            }
            return res;
        }
    }
}
