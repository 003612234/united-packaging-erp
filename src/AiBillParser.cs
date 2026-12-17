using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;

namespace UnitedERP
{
    public static class AiBillParser
    {
        public static Dictionary<string, object> ParsePurchaseDocument(string fileName, string mimeType, string base64Data, string geminiApiKey)
        {
            if (!string.IsNullOrWhiteSpace(geminiApiKey) && !string.IsNullOrWhiteSpace(base64Data))
            {
                try
                {
                    var live = CallGeminiVision(fileName, mimeType, base64Data, geminiApiKey.Trim());
                    if (live != null)
                    {
                        live["extractionMode"] = "GEMINI_AI_LIVE";
                        return live;
                    }
                }
                catch (Exception ex)
                {
                    var fallback = HeuristicOrDemoExtract(fileName, base64Data);
                    fallback["extractionMode"] = "OFFLINE_PREVIEW_FALLBACK";
                    fallback["aiWarning"] = "Gemini API error: " + ex.Message;
                    return fallback;
                }
            }

            var demo = HeuristicOrDemoExtract(fileName, base64Data);
            demo["extractionMode"] = "OFFLINE_SMART_PREVIEW";
            return demo;
        }

        private static Dictionary<string, object> CallGeminiVision(string fileName, string mimeType, string base64Data, string apiKey)
        {
            ServicePointManager.SecurityProtocol = (SecurityProtocolType)3072; // TLS 1.2
            string url = "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=" + Uri.EscapeDataString(apiKey);
            string prompt = "Extract this Indian corrugated manufacturing purchase bill or delivery challan into strict JSON only (no markdown): " +
                            "{ \"billType\": \"REEL\" or \"READY_BOARD\", \"supplierName\": string, \"invoiceNo\": string, \"dcNo\": string, " +
                            "\"billDate\": \"YYYY-MM-DD\", \"vehicleNo\": string, \"cgst\": number, \"sgst\": number, \"totalAmount\": number, " +
                            "\"lines\": [ { \"description\": string, \"reelNo\": string, \"gsm\": number, \"deckleCm\": number, \"bf\": number, \"qty\": number, \"unit\": \"KG\" or \"NOS\", \"rate\": number, \"amount\": number } ] }";

            var payload = new Dictionary<string, object>
            {
                { "contents", new object[] {
                    new Dictionary<string, object> {
                        { "parts", new object[] {
                            new Dictionary<string, object> { { "text", prompt } },
                            new Dictionary<string, object> {
                                { "inline_data", new Dictionary<string, object> {
                                    { "mime_type", string.IsNullOrEmpty(mimeType) ? "application/pdf" : mimeType },
                                    { "data", base64Data }
                                } }
                            }
                        } }
                    }
                } }
            };

            var ser = new JavaScriptSerializer();
            ser.MaxJsonLength = int.MaxValue;
            string body = ser.Serialize(payload);

            var req = (HttpWebRequest)WebRequest.Create(url);
            req.Method = "POST";
            req.ContentType = "application/json";
            req.Timeout = 45000;
            byte[] bytes = Encoding.UTF8.GetBytes(body);
            using (var stream = req.GetRequestStream())
            {
                stream.Write(bytes, 0, bytes.Length);
            }

            using (var resp = (HttpWebResponse)req.GetResponse())
            using (var sr = new StreamReader(resp.GetResponseStream(), Encoding.UTF8))
            {
                string raw = sr.ReadToEnd();
                var root = ser.Deserialize<Dictionary<string, object>>(raw);
                var candidates = root["candidates"] as System.Collections.IList;
                if (candidates == null || candidates.Count == 0) return null;
                var cand = candidates[0] as Dictionary<string, object>;
                var content = cand["content"] as Dictionary<string, object>;
                var parts = content["parts"] as System.Collections.IList;
                var part0 = parts[0] as Dictionary<string, object>;
                string text = Convert.ToString(part0["text"]).Trim();
                text = Regex.Replace(text, @"^```json\s*|\s*```$", "", RegexOptions.IgnoreCase | RegexOptions.Multiline).Trim();
                return ser.Deserialize<Dictionary<string, object>>(text);
            }
        }

        private static Dictionary<string, object> HeuristicOrDemoExtract(string fileName, string base64Data)
        {
            string lower = (fileName ?? "").ToLowerInvariant();
            if (lower.Contains("board") || lower.Contains("challan") || lower.Contains("appl"))
            {
                return new Dictionary<string, object>
                {
                    { "billType", "READY_BOARD" },
                    { "supplierName", "Andromeda Packaging Private Limited - Unit 2" },
                    { "invoiceNo", "U2/JW/01660/2627" },
                    { "dcNo", "JW-01660" },
                    { "billDate", DateTime.Now.ToString("yyyy-MM-dd") },
                    { "vehicleNo", "KA41A3319" },
                    { "cgst", 1485.0 },
                    { "sgst", 1485.0 },
                    { "totalAmount", 19470.0 },
                    { "lines", new object[] {
                        new Dictionary<string, object> {
                            { "description", "1102 Plan Boards" }, { "reelNo", "" }, { "gsm", 0 }, { "deckleCm", 0 }, { "bf", 0 },
                            { "qty", 200 }, { "unit", "NOS" }, { "rate", 20.0 }, { "amount", 4000.0 }
                        },
                        new Dictionary<string, object> {
                            { "description", "Brakes - 7 Redy Boards" }, { "reelNo", "" }, { "gsm", 0 }, { "deckleCm", 0 }, { "bf", 0 },
                            { "qty", 2500 }, { "unit", "NOS" }, { "rate", 5.0 }, { "amount", 12500.0 }
                        }
                    } }
                };
            }

            return new Dictionary<string, object>
            {
                { "billType", "REEL" },
                { "supplierName", "New Rain (Bangalore) Paper Agencies Pvt Ltd" },
                { "invoiceNo", "NRB/1780/2627" },
                { "dcNo", "1780" },
                { "billDate", DateTime.Now.ToString("yyyy-MM-dd") },
                { "vehicleNo", "KA02AM3105" },
                { "cgst", 8369.14 },
                { "sgst", 8369.14 },
                { "totalAmount", 109729.00 },
                { "lines", new object[] {
                    new Dictionary<string, object> {
                        { "description", "180 G 101.0 cm 22 Bf Kraft" }, { "reelNo", "5323" }, { "gsm", 180 }, { "deckleCm", 101.0 }, { "bf", 22 },
                        { "qty", 616.0 }, { "unit", "KG" }, { "rate", 45.20 }, { "amount", 27843.20 }
                    },
                    new Dictionary<string, object> {
                        { "description", "140 G 101.0 cm 22 Bf Kraft" }, { "reelNo", "5324" }, { "gsm", 140 }, { "deckleCm", 101.0 }, { "bf", 22 },
                        { "qty", 594.0 }, { "unit", "KG" }, { "rate", 45.20 }, { "amount", 26848.80 }
                    },
                    new Dictionary<string, object> {
                        { "description", "120 G 090.0 cm 18 Bf Kraft" }, { "reelNo", "5325" }, { "gsm", 120 }, { "deckleCm", 90.0 }, { "bf", 18 },
                        { "qty", 495.0 }, { "unit", "KG" }, { "rate", 39.20 }, { "amount", 19404.00 }
                    }
                } }
            };
        }
    }
}
