using System;
using System.Collections.Generic;

namespace UnitedERP
{
    public class SystemSettings
    {
        public int EditWindowDays { get; set; }
        public double WasteAlertPct { get; set; }
        public string CompanyName { get; set; }
        public string CompanyGstin { get; set; }
        public string GeminiApiKey { get; set; }
    }

    public class UserAccount
    {
        public int Id { get; set; }
        public string Name { get; set; }
        public string Username { get; set; }
        public string Pin { get; set; }
        public string RoleCode { get; set; }
        public string RoleName { get; set; }
        public List<string> Permissions { get; set; }
        public int? CreatedByUserId { get; set; }
        public bool IsActive { get; set; }
        public string CreatedAt { get; set; }

        public UserAccount()
        {
            Permissions = new List<string>();
        }
    }

    public class Party
    {
        public int Id { get; set; }
        public string Name { get; set; }
        public string PartyType { get; set; } // CUSTOMER, SUPPLIER, BOTH
        public string Gstin { get; set; }
        public string Address { get; set; }
        public string StateCode { get; set; }
    }

    public class ItemMaster
    {
        public int Id { get; set; }
        public string ItemCode { get; set; }
        public string ItemName { get; set; }
        public string Category { get; set; } // BOX, PAD
        public int CustomerId { get; set; }
        public int Ply { get; set; }
        public double DeckleCm { get; set; }
        public double CuttingSizeCm { get; set; }
        public string BoardSizeLabel { get; set; }
        public int UpsPerBoard { get; set; }
        public int DefaultGsm { get; set; }
        public int DefaultBf { get; set; }
        public List<string> MachineRoute { get; set; }
        public string DefaultSaleType { get; set; } // REGULAR, JOB_WORK
        public string HsnCode { get; set; }
        public double GstRate { get; set; }

        public ItemMaster()
        {
            MachineRoute = new List<string>();
        }
    }

    public class ReelItem
    {
        public int Id { get; set; }
        public string ReelNo { get; set; }
        public string Particulars { get; set; }
        public int Gsm { get; set; }
        public double DeckleCm { get; set; }
        public int Bf { get; set; }
        public string Grade { get; set; }
        public double InitialWeightKg { get; set; }
        public double CurrentWeightKg { get; set; }
        public double RatePerKg { get; set; }
        public double Value { get; set; }
        public bool IsBitReel { get; set; }
        public string Status { get; set; } // AVAILABLE, EXHAUSTED
        public int? PurchaseBillId { get; set; }
    }

    public class StockEntry
    {
        public int Id { get; set; }
        public string ItemName { get; set; }
        public int? ItemId { get; set; }
        public string Stage { get; set; } // 2_PLY, PAPER_SHEET, CORRUGATED_BOARD, BOX, PAD
        public int Qty { get; set; }
        public string UpdatedAt { get; set; }
    }

    public class StockLedgerEntry
    {
        public int Id { get; set; }
        public string StockCategory { get; set; }
        public string RefLabel { get; set; }
        public string TxnType { get; set; }
        public double QtyDelta { get; set; }
        public double BalanceAfter { get; set; }
        public string SourceRef { get; set; }
        public string CreatedByName { get; set; }
        public string CreatedAt { get; set; }
    }

    public class PurchaseOrder
    {
        public int Id { get; set; }
        public string PoNumber { get; set; }
        public int CustomerId { get; set; }
        public string CustomerName { get; set; }
        public string PoDate { get; set; }
        public string DueDate { get; set; }
        public string OrderType { get; set; } // REGULAR, JOB_WORK
        public string Status { get; set; } // OPEN, IN_PROGRESS, PARTIAL, COMPLETED
        public List<PoLineItem> Items { get; set; }

        public PurchaseOrder()
        {
            Items = new List<PoLineItem>();
        }
    }

    public class PoLineItem
    {
        public int Id { get; set; }
        public int PoId { get; set; }
        public int ItemId { get; set; }
        public string ItemName { get; set; }
        public int OrderedQty { get; set; }
        public double Rate { get; set; }
        public int ProducedQty { get; set; }
        public int DispatchedQty { get; set; }
    }

    public class WorkOrder
    {
        public int Id { get; set; }
        public string WoNumber { get; set; }
        public int PoId { get; set; }
        public string PoNumber { get; set; }
        public int PoLineItemId { get; set; }
        public int ItemId { get; set; }
        public string ItemName { get; set; }
        public string CustomerName { get; set; }
        public string PlannedDate { get; set; }
        public int TargetQty { get; set; }
        public int UseReadyBoardQty { get; set; }
        public int Use2PlyQty { get; set; }
        public int UsePaperQty { get; set; }
        public List<string> MachineRoute { get; set; }
        public string CurrentStage { get; set; }
        public string Status { get; set; } // IN_PRODUCTION, AWAITING_FINAL_CONFIRM, CONFIRMED
        public string ExecutedByName { get; set; }
        public int FinalConfirmedQty { get; set; }
        public string FinalConfirmedByName { get; set; }
        public string FinalConfirmedAt { get; set; }

        public WorkOrder()
        {
            MachineRoute = new List<string>();
        }
    }

    public class CorrugationLog
    {
        public int Id { get; set; }
        public int WorkOrderId { get; set; }
        public string WoNumber { get; set; }
        public string ItemName { get; set; }
        public int OperatorId { get; set; }
        public string OperatorName { get; set; }
        public string LogDate { get; set; }
        public int ReelId { get; set; }
        public string ReelNo { get; set; }
        public int Gsm { get; set; }
        public double DeckleCm { get; set; }
        public int Bf { get; set; }
        public double CuttingSizeCm { get; set; }
        public double ConsumedWeightKg { get; set; }
        public double BitReelRemainingKg { get; set; }
        public int TwoPlyQty { get; set; }
        public int PaperSheetQty { get; set; }
        public double WasteKg { get; set; }
        public bool IsManualReel { get; set; }
        public string CreatedAt { get; set; }
    }

    public class MachineStageLog
    {
        public int Id { get; set; }
        public int WorkOrderId { get; set; }
        public string WoNumber { get; set; }
        public string ItemName { get; set; }
        public string MachineCode { get; set; }
        public int OperatorId { get; set; }
        public string OperatorName { get; set; }
        public string LogDate { get; set; }
        public string BoardSize { get; set; }
        public int Ply { get; set; }
        public int InputQty { get; set; }
        public int OutputQty { get; set; }
        public int WasteQty { get; set; }
        public int UpsMultiplier { get; set; }
        public bool HighWasteAlert { get; set; }
        public string Notes { get; set; }
        public string CreatedAt { get; set; }
    }

    public class PurchaseBill
    {
        public int Id { get; set; }
        public string BillType { get; set; } // REEL, READY_BOARD
        public int SupplierId { get; set; }
        public string SupplierName { get; set; }
        public string InvoiceNo { get; set; }
        public string DcNo { get; set; }
        public string BillDate { get; set; }
        public string VehicleNo { get; set; }
        public double Subtotal { get; set; }
        public double Cgst { get; set; }
        public double Sgst { get; set; }
        public double TotalAmount { get; set; }
        public string EntryMode { get; set; } // MANUAL, AI_UPLOAD
        public string EnteredByName { get; set; }
        public string CreatedAt { get; set; }
        public List<PurchaseBillLine> Lines { get; set; }

        public PurchaseBill()
        {
            Lines = new List<PurchaseBillLine>();
        }
    }

    public class PurchaseBillLine
    {
        public string Description { get; set; }
        public string ReelNo { get; set; }
        public int Gsm { get; set; }
        public double DeckleCm { get; set; }
        public int Bf { get; set; }
        public double Qty { get; set; }
        public string Unit { get; set; } // KG, NOS
        public double Rate { get; set; }
        public double Amount { get; set; }
    }

    public class DispatchRecord
    {
        public int Id { get; set; }
        public string DispatchNo { get; set; }
        public int PoId { get; set; }
        public string PoNumber { get; set; }
        public int PoLineItemId { get; set; }
        public int? WorkOrderId { get; set; }
        public int ItemId { get; set; }
        public string ItemName { get; set; }
        public int CustomerId { get; set; }
        public string CustomerName { get; set; }
        public int DispatchedQty { get; set; }
        public string VehicleNo { get; set; }
        public string DispatchDate { get; set; }
        public string OrderType { get; set; } // REGULAR, JOB_WORK
        public string ConfirmedByPaName { get; set; }
        public string ForwardedToAccountsAt { get; set; }
        public string BillingStatus { get; set; } // PENDING, BILLED
    }

    public class SaleBill
    {
        public int Id { get; set; }
        public string InvoiceNo { get; set; }
        public int CustomerId { get; set; }
        public string CustomerName { get; set; }
        public string BillDate { get; set; }
        public string SaleType { get; set; } // REGULAR, JOB_WORK
        public string HsnCode { get; set; }
        public int? DispatchId { get; set; }
        public string ItemSummary { get; set; }
        public int TotalQty { get; set; }
        public double Subtotal { get; set; }
        public double Cgst { get; set; }
        public double Sgst { get; set; }
        public double TotalAmount { get; set; }
        public string EnteredByName { get; set; }
        public string CreatedAt { get; set; }
    }

    public class EditRequest
    {
        public int Id { get; set; }
        public string TargetType { get; set; } // CORRUGATION_LOG, MACHINE_LOG
        public int RecordId { get; set; }
        public int RequestedById { get; set; }
        public string RequestedByName { get; set; }
        public string Reason { get; set; }
        public int NewOutputQty { get; set; }
        public int NewWasteQty { get; set; }
        public string Status { get; set; } // PENDING, APPROVED, REJECTED
        public string ReviewedByName { get; set; }
        public string CreatedAt { get; set; }
    }

    public class AuditLog
    {
        public int Id { get; set; }
        public string UserName { get; set; }
        public string Action { get; set; }
        public string EntityType { get; set; }
        public int EntityId { get; set; }
        public string Details { get; set; }
        public string CreatedAt { get; set; }
    }

    public class ErpDatabase
    {
        public SystemSettings Settings { get; set; }
        public List<UserAccount> Users { get; set; }
        public List<Party> Parties { get; set; }
        public List<ItemMaster> Items { get; set; }
        public List<ReelItem> Reels { get; set; }
        public List<StockEntry> SemiFinishedStock { get; set; }
        public List<StockEntry> FinishedStock { get; set; }
        public List<StockLedgerEntry> StockLedger { get; set; }
        public List<PurchaseOrder> PurchaseOrders { get; set; }
        public List<WorkOrder> WorkOrders { get; set; }
        public List<CorrugationLog> CorrugationLogs { get; set; }
        public List<MachineStageLog> MachineLogs { get; set; }
        public List<PurchaseBill> PurchaseBills { get; set; }
        public List<DispatchRecord> Dispatches { get; set; }
        public List<SaleBill> SaleBills { get; set; }
        public List<EditRequest> EditRequests { get; set; }
        public List<AuditLog> AuditLogs { get; set; }

        public int NextId { get; set; }

        public ErpDatabase()
        {
            Settings = new SystemSettings();
            Users = new List<UserAccount>();
            Parties = new List<Party>();
            Items = new List<ItemMaster>();
            Reels = new List<ReelItem>();
            SemiFinishedStock = new List<StockEntry>();
            FinishedStock = new List<StockEntry>();
            StockLedger = new List<StockLedgerEntry>();
            PurchaseOrders = new List<PurchaseOrder>();
            WorkOrders = new List<WorkOrder>();
            CorrugationLogs = new List<CorrugationLog>();
            MachineLogs = new List<MachineStageLog>();
            PurchaseBills = new List<PurchaseBill>();
            Dispatches = new List<DispatchRecord>();
            SaleBills = new List<SaleBill>();
            EditRequests = new List<EditRequest>();
            AuditLogs = new List<AuditLog>();
            NextId = 1000;
        }
    }
}
