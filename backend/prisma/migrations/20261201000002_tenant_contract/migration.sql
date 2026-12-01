BEGIN;
-- Resolve only audit records with an authoritative existing user; unresolved rows fail NOT NULL.
UPDATE "AuditEvent" a SET "tenantId" = u."tenantId" FROM "User" u WHERE a."tenantId" IS NULL AND a."userId" = u.id;
-- DropIndex
DROP INDEX "Sequence_branchCode_prefix_year_key";

-- DropIndex
DROP INDEX "SystemSetting_tenantId_key_key";

-- DropIndex
DROP INDEX "Branch_code_key";

-- DropIndex
DROP INDEX "Appointment_appointmentNumber_key";

-- DropIndex
DROP INDEX "CashTransfer_transferNumber_key";

-- DropIndex
DROP INDEX "InventoryItem_sku_key";

-- DropIndex
DROP INDEX "StockMovement_movementNumber_key";

-- DropIndex
DROP INDEX "Supplier_supplierCode_key";

-- DropIndex
DROP INDEX "Purchase_purchaseNumber_key";

-- DropIndex
DROP INDEX "SupplierPayment_paymentNumber_key";

-- DropIndex
DROP INDEX "SupplierReturn_returnNumber_key";

-- DropIndex
DROP INDEX "StockSettlement_settlementNumber_key";

-- DropIndex
DROP INDEX "Invoice_invoiceNumber_key";

-- DropIndex
DROP INDEX "InvoicePayment_receiptNumber_key";

-- DropIndex
DROP INDEX "InvoiceRefund_refundNumber_key";

-- DropIndex
DROP INDEX "Expense_voucherNumber_key";

-- DropIndex
DROP INDEX "Settlement_settlementNumber_key";

-- DropIndex
DROP INDEX "CashVarianceAdjustment_adjustmentNumber_key";

-- DropIndex
DROP INDEX "LeaveRecord_leaveNumber_key";

-- DropIndex
DROP INDEX "OvertimeRecord_overtimeNumber_key";

-- DropIndex
DROP INDEX "PayrollPayment_paymentNumber_key";

-- DropIndex
DROP INDEX "SalaryAdvance_advanceNumber_key";

-- DropIndex
DROP INDEX "CommissionPayment_paymentNumber_key";

-- DropIndex
DROP INDEX "TipReceipt_receiptNumber_key";

-- DropIndex
DROP INDEX "TipAllocation_allocationNumber_key";

-- DropIndex
DROP INDEX "TipPayout_payoutNumber_key";

-- DropIndex
DROP INDEX "Booking_bookingNumber_key";

-- DropIndex
DROP INDEX "BookingPayment_receiptNumber_key";

-- AlterTable
ALTER TABLE "Sequence" ALTER COLUMN "tenantId" SET NOT NULL;

-- AlterTable
ALTER TABLE "IdempotencyKey" ALTER COLUMN "tenantId" SET NOT NULL;

-- AlterTable
ALTER TABLE "AuditEvent" ALTER COLUMN "tenantId" SET NOT NULL;

-- AlterTable
ALTER TABLE "SystemSetting" DROP CONSTRAINT "SystemSetting_pkey",
ALTER COLUMN "tenantId" SET NOT NULL,
ADD CONSTRAINT "SystemSetting_pkey" PRIMARY KEY ("tenantId", "key");

-- AlterTable
ALTER TABLE "User" ALTER COLUMN "tenantId" SET NOT NULL;

-- AlterTable
ALTER TABLE "Branch" ALTER COLUMN "tenantId" SET NOT NULL;

-- AlterTable
ALTER TABLE "TaxRule" ALTER COLUMN "tenantId" SET NOT NULL;

-- AlterTable
ALTER TABLE "PaymentAccount" ALTER COLUMN "tenantId" SET NOT NULL;

-- AlterTable
ALTER TABLE "ExpenseCategory" ALTER COLUMN "tenantId" SET NOT NULL;

-- AlterTable
ALTER TABLE "PayrollPolicy" ALTER COLUMN "tenantId" SET NOT NULL;

-- AlterTable
ALTER TABLE "Staff" ALTER COLUMN "tenantId" SET NOT NULL;

-- AlterTable
ALTER TABLE "ServiceCategory" ALTER COLUMN "tenantId" SET NOT NULL;

-- AlterTable
ALTER TABLE "Service" ALTER COLUMN "tenantId" SET NOT NULL;

-- AlterTable
ALTER TABLE "Package" ALTER COLUMN "tenantId" SET NOT NULL;

-- AlterTable
ALTER TABLE "Client" ALTER COLUMN "tenantId" SET NOT NULL;

-- AlterTable
ALTER TABLE "Appointment" ALTER COLUMN "tenantId" SET NOT NULL;

-- AlterTable
ALTER TABLE "CashDrawer" ALTER COLUMN "tenantId" SET NOT NULL;

-- AlterTable
ALTER TABLE "DrawerMovement" ALTER COLUMN "tenantId" SET NOT NULL;

-- AlterTable
ALTER TABLE "AccountMovement" ALTER COLUMN "tenantId" SET NOT NULL;

-- AlterTable
ALTER TABLE "CashTransfer" ALTER COLUMN "tenantId" SET NOT NULL;

-- AlterTable
ALTER TABLE "InventoryItem" ALTER COLUMN "tenantId" SET NOT NULL;

-- AlterTable
ALTER TABLE "InventoryBatch" ALTER COLUMN "tenantId" SET NOT NULL;

-- AlterTable
ALTER TABLE "StockMovement" ALTER COLUMN "tenantId" SET NOT NULL;

-- AlterTable
ALTER TABLE "Supplier" ALTER COLUMN "tenantId" SET NOT NULL;

-- AlterTable
ALTER TABLE "SupplierLedger" ALTER COLUMN "tenantId" SET NOT NULL;

-- AlterTable
ALTER TABLE "Purchase" ALTER COLUMN "tenantId" SET NOT NULL;

-- AlterTable
ALTER TABLE "SupplierPayment" ALTER COLUMN "tenantId" SET NOT NULL;

-- AlterTable
ALTER TABLE "SupplierReturn" ALTER COLUMN "tenantId" SET NOT NULL;

-- AlterTable
ALTER TABLE "StockSettlement" ALTER COLUMN "tenantId" SET NOT NULL;

-- AlterTable
ALTER TABLE "Invoice" ALTER COLUMN "tenantId" SET NOT NULL;

-- AlterTable
ALTER TABLE "InvoicePayment" ALTER COLUMN "tenantId" SET NOT NULL;

-- AlterTable
ALTER TABLE "CommissionEvent" ALTER COLUMN "tenantId" SET NOT NULL;

-- AlterTable
ALTER TABLE "InvoiceRefund" ALTER COLUMN "tenantId" SET NOT NULL;

-- AlterTable
ALTER TABLE "Expense" ALTER COLUMN "tenantId" SET NOT NULL;

-- AlterTable
ALTER TABLE "Settlement" ALTER COLUMN "tenantId" SET NOT NULL;

-- AlterTable
ALTER TABLE "CashVarianceAdjustment" ALTER COLUMN "tenantId" SET NOT NULL;

-- AlterTable
ALTER TABLE "AttendanceRecord" ALTER COLUMN "tenantId" SET NOT NULL;

-- AlterTable
ALTER TABLE "LeaveRecord" ALTER COLUMN "tenantId" SET NOT NULL;

-- AlterTable
ALTER TABLE "BranchHoliday" ALTER COLUMN "tenantId" SET NOT NULL;

-- AlterTable
ALTER TABLE "OvertimeRecord" ALTER COLUMN "tenantId" SET NOT NULL;

-- AlterTable
ALTER TABLE "PayrollRun" ALTER COLUMN "tenantId" SET NOT NULL;

-- AlterTable
ALTER TABLE "PayrollPayment" ALTER COLUMN "tenantId" SET NOT NULL;

-- AlterTable
ALTER TABLE "StaffAllowance" ALTER COLUMN "tenantId" SET NOT NULL;

-- AlterTable
ALTER TABLE "PayrollAdjustment" ALTER COLUMN "tenantId" SET NOT NULL;

-- AlterTable
ALTER TABLE "SalaryAdvance" ALTER COLUMN "tenantId" SET NOT NULL;

-- AlterTable
ALTER TABLE "CommissionRun" ALTER COLUMN "tenantId" SET NOT NULL;

-- AlterTable
ALTER TABLE "CommissionPayment" ALTER COLUMN "tenantId" SET NOT NULL;

-- AlterTable
ALTER TABLE "TipReceipt" ALTER COLUMN "tenantId" SET NOT NULL;

-- AlterTable
ALTER TABLE "TipAllocation" ALTER COLUMN "tenantId" SET NOT NULL;

-- AlterTable
ALTER TABLE "TipPayout" ALTER COLUMN "tenantId" SET NOT NULL;

-- AlterTable
ALTER TABLE "Device" ALTER COLUMN "tenantId" SET NOT NULL;

-- AlterTable
ALTER TABLE "DeviceLog" ALTER COLUMN "tenantId" SET NOT NULL;

-- AlterTable
ALTER TABLE "Booking" ALTER COLUMN "tenantId" SET NOT NULL;

-- AlterTable
ALTER TABLE "BookingPayment" ALTER COLUMN "tenantId" SET NOT NULL;


COMMIT;
