-- CreateEnum
CREATE TYPE "TenantStatus" AS ENUM ('TRIAL', 'ACTIVE', 'PAST_DUE', 'SUSPENDED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "SubscriptionStatus" AS ENUM ('TRIALING', 'ACTIVE', 'GRACE_PERIOD', 'PAST_DUE', 'SUSPENDED', 'CANCELLED', 'EXPIRED');

-- AlterTable
ALTER TABLE "AccountMovement" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "Appointment" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "AttendanceRecord" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "AuditEvent" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "Booking" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "BookingPayment" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "Branch" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "BranchHoliday" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "CashDrawer" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "CashTransfer" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "CashVarianceAdjustment" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "Client" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "CommissionEvent" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "CommissionPayment" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "CommissionRun" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "Device" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "DeviceLog" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "DrawerMovement" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "Expense" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "ExpenseCategory" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "IdempotencyKey" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "InventoryBatch" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "InventoryItem" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "Invoice" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "InvoicePayment" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "InvoiceRefund" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "LeaveRecord" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "OvertimeRecord" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "Package" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "PaymentAccount" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "PayrollAdjustment" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "PayrollPayment" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "PayrollPolicy" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "PayrollRun" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "Purchase" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "SalaryAdvance" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "Sequence" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "Service" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "ServiceCategory" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "Settlement" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "Staff" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "StaffAllowance" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "StockMovement" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "StockSettlement" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "Supplier" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "SupplierLedger" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "SupplierPayment" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "SupplierReturn" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "SystemSetting" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "TaxRule" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "TipAllocation" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "TipPayout" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "TipReceipt" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "tenantId" TEXT;

-- CreateTable
CREATE TABLE "Tenant" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "status" "TenantStatus" NOT NULL DEFAULT 'TRIAL',
    "customDomain" TEXT,
    "contactName" TEXT,
    "contactEmail" TEXT,
    "contactPhone" TEXT,
    "address" TEXT,
    "city" TEXT,
    "country" TEXT NOT NULL DEFAULT 'Pakistan',
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Karachi',
    "currency" TEXT NOT NULL DEFAULT 'PKR',
    "logoUrl" TEXT,
    "brandPrimaryColor" TEXT,
    "platformTenantId" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "suspendedAt" TIMESTAMP(3),
    "suspensionReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Tenant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TenantEntitlement" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "planCode" TEXT NOT NULL DEFAULT 'STARTER',
    "planName" TEXT,
    "subscriptionStatus" "SubscriptionStatus" NOT NULL DEFAULT 'TRIALING',
    "maxBranches" INTEGER NOT NULL DEFAULT 1,
    "maxUsers" INTEGER NOT NULL DEFAULT 5,
    "maxStaff" INTEGER NOT NULL DEFAULT 10,
    "enabledFeatures" JSONB NOT NULL DEFAULT '{}',
    "trialEndsAt" TIMESTAMP(3),
    "subscriptionStartsAt" TIMESTAMP(3),
    "subscriptionEndsAt" TIMESTAMP(3),
    "graceEndsAt" TIMESTAMP(3),
    "lastSyncedAt" TIMESTAMP(3),
    "syncVersion" INTEGER NOT NULL DEFAULT 1,
    "platformSubscriptionId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TenantEntitlement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Tenant_slug_key" ON "Tenant"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "Tenant_customDomain_key" ON "Tenant"("customDomain");

-- CreateIndex
CREATE UNIQUE INDEX "Tenant_platformTenantId_key" ON "Tenant"("platformTenantId");

-- CreateIndex
CREATE INDEX "Tenant_status_idx" ON "Tenant"("status");

-- CreateIndex
CREATE INDEX "Tenant_isActive_idx" ON "Tenant"("isActive");

-- CreateIndex
CREATE UNIQUE INDEX "TenantEntitlement_tenantId_key" ON "TenantEntitlement"("tenantId");

-- CreateIndex
CREATE INDEX "TenantEntitlement_subscriptionStatus_idx" ON "TenantEntitlement"("subscriptionStatus");

-- CreateIndex
CREATE INDEX "TenantEntitlement_subscriptionEndsAt_idx" ON "TenantEntitlement"("subscriptionEndsAt");

-- CreateIndex
CREATE INDEX "AccountMovement_tenantId_branchId_idx" ON "AccountMovement"("tenantId", "branchId");

-- CreateIndex
CREATE INDEX "AccountMovement_tenantId_branchId_createdAt_idx" ON "AccountMovement"("tenantId", "branchId", "createdAt");

-- CreateIndex
CREATE INDEX "Appointment_tenantId_branchId_idx" ON "Appointment"("tenantId", "branchId");

-- CreateIndex
CREATE INDEX "Appointment_tenantId_branchId_date_idx" ON "Appointment"("tenantId", "branchId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "Appointment_tenantId_appointmentNumber_key" ON "Appointment"("tenantId", "appointmentNumber");

-- CreateIndex
CREATE INDEX "AttendanceRecord_tenantId_branchId_idx" ON "AttendanceRecord"("tenantId", "branchId");

-- CreateIndex
CREATE INDEX "AttendanceRecord_tenantId_branchId_workDate_idx" ON "AttendanceRecord"("tenantId", "branchId", "workDate");

-- CreateIndex
CREATE INDEX "AuditEvent_tenantId_branchId_idx" ON "AuditEvent"("tenantId", "branchId");

-- CreateIndex
CREATE INDEX "AuditEvent_tenantId_createdAt_idx" ON "AuditEvent"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "Booking_tenantId_branchId_idx" ON "Booking"("tenantId", "branchId");

-- CreateIndex
CREATE INDEX "Booking_tenantId_branchId_eventDate_idx" ON "Booking"("tenantId", "branchId", "eventDate");

-- CreateIndex
CREATE UNIQUE INDEX "Booking_tenantId_bookingNumber_key" ON "Booking"("tenantId", "bookingNumber");

-- CreateIndex
CREATE INDEX "BookingPayment_tenantId_branchId_idx" ON "BookingPayment"("tenantId", "branchId");

-- CreateIndex
CREATE INDEX "BookingPayment_tenantId_branchId_date_idx" ON "BookingPayment"("tenantId", "branchId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "BookingPayment_tenantId_receiptNumber_key" ON "BookingPayment"("tenantId", "receiptNumber");

-- CreateIndex
CREATE INDEX "Branch_tenantId_idx" ON "Branch"("tenantId");

-- CreateIndex
CREATE INDEX "Branch_tenantId_isActive_idx" ON "Branch"("tenantId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "Branch_tenantId_code_key" ON "Branch"("tenantId", "code");

-- CreateIndex
CREATE INDEX "BranchHoliday_tenantId_branchId_idx" ON "BranchHoliday"("tenantId", "branchId");

-- CreateIndex
CREATE UNIQUE INDEX "BranchHoliday_tenantId_branchId_date_key" ON "BranchHoliday"("tenantId", "branchId", "date");

-- CreateIndex
CREATE INDEX "CashDrawer_tenantId_branchId_idx" ON "CashDrawer"("tenantId", "branchId");

-- CreateIndex
CREATE INDEX "CashTransfer_tenantId_branchId_idx" ON "CashTransfer"("tenantId", "branchId");

-- CreateIndex
CREATE UNIQUE INDEX "CashTransfer_tenantId_transferNumber_key" ON "CashTransfer"("tenantId", "transferNumber");

-- CreateIndex
CREATE INDEX "CashVarianceAdjustment_tenantId_branchId_idx" ON "CashVarianceAdjustment"("tenantId", "branchId");

-- CreateIndex
CREATE UNIQUE INDEX "CashVarianceAdjustment_tenantId_adjustmentNumber_key" ON "CashVarianceAdjustment"("tenantId", "adjustmentNumber");

-- CreateIndex
CREATE INDEX "Client_tenantId_branchId_idx" ON "Client"("tenantId", "branchId");

-- CreateIndex
CREATE UNIQUE INDEX "Client_tenantId_branchId_phoneNormalized_key" ON "Client"("tenantId", "branchId", "phoneNormalized");

-- CreateIndex
CREATE INDEX "CommissionEvent_tenantId_branchId_idx" ON "CommissionEvent"("tenantId", "branchId");

-- CreateIndex
CREATE INDEX "CommissionEvent_tenantId_branchId_eventDate_idx" ON "CommissionEvent"("tenantId", "branchId", "eventDate");

-- CreateIndex
CREATE INDEX "CommissionPayment_tenantId_branchId_idx" ON "CommissionPayment"("tenantId", "branchId");

-- CreateIndex
CREATE UNIQUE INDEX "CommissionPayment_tenantId_paymentNumber_key" ON "CommissionPayment"("tenantId", "paymentNumber");

-- CreateIndex
CREATE UNIQUE INDEX "CommissionPayment_tenantId_requestKey_key" ON "CommissionPayment"("tenantId", "requestKey");

-- CreateIndex
CREATE INDEX "CommissionRun_tenantId_branchId_idx" ON "CommissionRun"("tenantId", "branchId");

-- CreateIndex
CREATE INDEX "Device_tenantId_branchId_idx" ON "Device"("tenantId", "branchId");

-- CreateIndex
CREATE INDEX "DeviceLog_tenantId_branchId_idx" ON "DeviceLog"("tenantId", "branchId");

-- CreateIndex
CREATE INDEX "DrawerMovement_tenantId_branchId_idx" ON "DrawerMovement"("tenantId", "branchId");

-- CreateIndex
CREATE INDEX "DrawerMovement_tenantId_branchId_createdAt_idx" ON "DrawerMovement"("tenantId", "branchId", "createdAt");

-- CreateIndex
CREATE INDEX "Expense_tenantId_branchId_idx" ON "Expense"("tenantId", "branchId");

-- CreateIndex
CREATE INDEX "Expense_tenantId_branchId_expenseDate_idx" ON "Expense"("tenantId", "branchId", "expenseDate");

-- CreateIndex
CREATE UNIQUE INDEX "Expense_tenantId_voucherNumber_key" ON "Expense"("tenantId", "voucherNumber");

-- CreateIndex
CREATE INDEX "ExpenseCategory_tenantId_branchId_idx" ON "ExpenseCategory"("tenantId", "branchId");

-- CreateIndex
CREATE UNIQUE INDEX "ExpenseCategory_tenantId_branchId_name_key" ON "ExpenseCategory"("tenantId", "branchId", "name");

-- CreateIndex
CREATE INDEX "IdempotencyKey_tenantId_createdAt_idx" ON "IdempotencyKey"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "InventoryBatch_tenantId_branchId_idx" ON "InventoryBatch"("tenantId", "branchId");

-- CreateIndex
CREATE INDEX "InventoryItem_tenantId_idx" ON "InventoryItem"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "InventoryItem_tenantId_sku_key" ON "InventoryItem"("tenantId", "sku");

-- CreateIndex
CREATE INDEX "Invoice_tenantId_branchId_idx" ON "Invoice"("tenantId", "branchId");

-- CreateIndex
CREATE INDEX "Invoice_tenantId_branchId_date_idx" ON "Invoice"("tenantId", "branchId", "date");

-- CreateIndex
CREATE INDEX "Invoice_tenantId_branchId_status_idx" ON "Invoice"("tenantId", "branchId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Invoice_tenantId_invoiceNumber_key" ON "Invoice"("tenantId", "invoiceNumber");

-- CreateIndex
CREATE INDEX "InvoicePayment_tenantId_branchId_idx" ON "InvoicePayment"("tenantId", "branchId");

-- CreateIndex
CREATE INDEX "InvoicePayment_tenantId_branchId_date_idx" ON "InvoicePayment"("tenantId", "branchId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "InvoicePayment_tenantId_receiptNumber_key" ON "InvoicePayment"("tenantId", "receiptNumber");

-- CreateIndex
CREATE INDEX "InvoiceRefund_tenantId_idx" ON "InvoiceRefund"("tenantId");

-- CreateIndex
CREATE INDEX "InvoiceRefund_tenantId_refundDate_idx" ON "InvoiceRefund"("tenantId", "refundDate");

-- CreateIndex
CREATE UNIQUE INDEX "InvoiceRefund_tenantId_refundNumber_key" ON "InvoiceRefund"("tenantId", "refundNumber");

-- CreateIndex
CREATE INDEX "LeaveRecord_tenantId_branchId_idx" ON "LeaveRecord"("tenantId", "branchId");

-- CreateIndex
CREATE UNIQUE INDEX "LeaveRecord_tenantId_leaveNumber_key" ON "LeaveRecord"("tenantId", "leaveNumber");

-- CreateIndex
CREATE INDEX "OvertimeRecord_tenantId_branchId_idx" ON "OvertimeRecord"("tenantId", "branchId");

-- CreateIndex
CREATE UNIQUE INDEX "OvertimeRecord_tenantId_overtimeNumber_key" ON "OvertimeRecord"("tenantId", "overtimeNumber");

-- CreateIndex
CREATE INDEX "Package_tenantId_branchId_idx" ON "Package"("tenantId", "branchId");

-- CreateIndex
CREATE UNIQUE INDEX "Package_tenantId_branchId_code_key" ON "Package"("tenantId", "branchId", "code");

-- CreateIndex
CREATE INDEX "PaymentAccount_tenantId_idx" ON "PaymentAccount"("tenantId");

-- CreateIndex
CREATE INDEX "PaymentAccount_tenantId_branchId_idx" ON "PaymentAccount"("tenantId", "branchId");

-- CreateIndex
CREATE INDEX "PayrollAdjustment_tenantId_branchId_idx" ON "PayrollAdjustment"("tenantId", "branchId");

-- CreateIndex
CREATE INDEX "PayrollPayment_tenantId_branchId_idx" ON "PayrollPayment"("tenantId", "branchId");

-- CreateIndex
CREATE UNIQUE INDEX "PayrollPayment_tenantId_paymentNumber_key" ON "PayrollPayment"("tenantId", "paymentNumber");

-- CreateIndex
CREATE UNIQUE INDEX "PayrollPayment_tenantId_requestKey_key" ON "PayrollPayment"("tenantId", "requestKey");

-- CreateIndex
CREATE INDEX "PayrollPolicy_tenantId_branchId_idx" ON "PayrollPolicy"("tenantId", "branchId");

-- CreateIndex
CREATE UNIQUE INDEX "PayrollPolicy_tenantId_branchId_key" ON "PayrollPolicy"("tenantId", "branchId");

-- CreateIndex
CREATE INDEX "PayrollRun_tenantId_branchId_idx" ON "PayrollRun"("tenantId", "branchId");

-- CreateIndex
CREATE INDEX "Purchase_tenantId_branchId_idx" ON "Purchase"("tenantId", "branchId");

-- CreateIndex
CREATE INDEX "Purchase_tenantId_branchId_purchaseDate_idx" ON "Purchase"("tenantId", "branchId", "purchaseDate");

-- CreateIndex
CREATE UNIQUE INDEX "Purchase_tenantId_purchaseNumber_key" ON "Purchase"("tenantId", "purchaseNumber");

-- CreateIndex
CREATE INDEX "SalaryAdvance_tenantId_branchId_idx" ON "SalaryAdvance"("tenantId", "branchId");

-- CreateIndex
CREATE UNIQUE INDEX "SalaryAdvance_tenantId_advanceNumber_key" ON "SalaryAdvance"("tenantId", "advanceNumber");

-- CreateIndex
CREATE INDEX "Sequence_tenantId_idx" ON "Sequence"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "Sequence_tenantId_branchCode_prefix_year_key" ON "Sequence"("tenantId", "branchCode", "prefix", "year");

-- CreateIndex
CREATE INDEX "Service_tenantId_branchId_idx" ON "Service"("tenantId", "branchId");

-- CreateIndex
CREATE UNIQUE INDEX "Service_tenantId_branchId_code_key" ON "Service"("tenantId", "branchId", "code");

-- CreateIndex
CREATE INDEX "ServiceCategory_tenantId_branchId_idx" ON "ServiceCategory"("tenantId", "branchId");

-- CreateIndex
CREATE UNIQUE INDEX "ServiceCategory_tenantId_branchId_name_key" ON "ServiceCategory"("tenantId", "branchId", "name");

-- CreateIndex
CREATE INDEX "Settlement_tenantId_branchId_idx" ON "Settlement"("tenantId", "branchId");

-- CreateIndex
CREATE UNIQUE INDEX "Settlement_tenantId_settlementNumber_key" ON "Settlement"("tenantId", "settlementNumber");

-- CreateIndex
CREATE INDEX "Staff_tenantId_branchId_idx" ON "Staff"("tenantId", "branchId");

-- CreateIndex
CREATE UNIQUE INDEX "Staff_tenantId_branchId_employeeCode_key" ON "Staff"("tenantId", "branchId", "employeeCode");

-- CreateIndex
CREATE INDEX "StaffAllowance_tenantId_branchId_idx" ON "StaffAllowance"("tenantId", "branchId");

-- CreateIndex
CREATE INDEX "StockMovement_tenantId_branchId_idx" ON "StockMovement"("tenantId", "branchId");

-- CreateIndex
CREATE INDEX "StockMovement_tenantId_branchId_createdAt_idx" ON "StockMovement"("tenantId", "branchId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "StockMovement_tenantId_movementNumber_key" ON "StockMovement"("tenantId", "movementNumber");

-- CreateIndex
CREATE INDEX "StockSettlement_tenantId_branchId_idx" ON "StockSettlement"("tenantId", "branchId");

-- CreateIndex
CREATE UNIQUE INDEX "StockSettlement_tenantId_settlementNumber_key" ON "StockSettlement"("tenantId", "settlementNumber");

-- CreateIndex
CREATE INDEX "Supplier_tenantId_idx" ON "Supplier"("tenantId");

-- CreateIndex
CREATE INDEX "Supplier_tenantId_branchId_idx" ON "Supplier"("tenantId", "branchId");

-- CreateIndex
CREATE UNIQUE INDEX "Supplier_tenantId_supplierCode_key" ON "Supplier"("tenantId", "supplierCode");

-- CreateIndex
CREATE INDEX "SupplierLedger_tenantId_branchId_idx" ON "SupplierLedger"("tenantId", "branchId");

-- CreateIndex
CREATE INDEX "SupplierPayment_tenantId_branchId_idx" ON "SupplierPayment"("tenantId", "branchId");

-- CreateIndex
CREATE UNIQUE INDEX "SupplierPayment_tenantId_paymentNumber_key" ON "SupplierPayment"("tenantId", "paymentNumber");

-- CreateIndex
CREATE INDEX "SupplierReturn_tenantId_branchId_idx" ON "SupplierReturn"("tenantId", "branchId");

-- CreateIndex
CREATE UNIQUE INDEX "SupplierReturn_tenantId_returnNumber_key" ON "SupplierReturn"("tenantId", "returnNumber");

-- CreateIndex
CREATE INDEX "SystemSetting_tenantId_idx" ON "SystemSetting"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "SystemSetting_tenantId_key_key" ON "SystemSetting"("tenantId", "key");

-- CreateIndex
CREATE INDEX "TaxRule_tenantId_idx" ON "TaxRule"("tenantId");

-- CreateIndex
CREATE INDEX "TaxRule_tenantId_branchId_idx" ON "TaxRule"("tenantId", "branchId");

-- CreateIndex
CREATE INDEX "TipAllocation_tenantId_branchId_idx" ON "TipAllocation"("tenantId", "branchId");

-- CreateIndex
CREATE UNIQUE INDEX "TipAllocation_tenantId_allocationNumber_key" ON "TipAllocation"("tenantId", "allocationNumber");

-- CreateIndex
CREATE INDEX "TipPayout_tenantId_branchId_idx" ON "TipPayout"("tenantId", "branchId");

-- CreateIndex
CREATE UNIQUE INDEX "TipPayout_tenantId_payoutNumber_key" ON "TipPayout"("tenantId", "payoutNumber");

-- CreateIndex
CREATE INDEX "TipReceipt_tenantId_branchId_idx" ON "TipReceipt"("tenantId", "branchId");

-- CreateIndex
CREATE INDEX "TipReceipt_tenantId_branchId_collectionDate_idx" ON "TipReceipt"("tenantId", "branchId", "collectionDate");

-- CreateIndex
CREATE UNIQUE INDEX "TipReceipt_tenantId_receiptNumber_key" ON "TipReceipt"("tenantId", "receiptNumber");

-- CreateIndex
CREATE UNIQUE INDEX "TipReceipt_tenantId_paymentId_key" ON "TipReceipt"("tenantId", "paymentId");

-- CreateIndex
CREATE INDEX "User_tenantId_idx" ON "User"("tenantId");

-- CreateIndex
CREATE INDEX "User_tenantId_branchId_idx" ON "User"("tenantId", "branchId");

-- CreateIndex
CREATE UNIQUE INDEX "User_tenantId_email_key" ON "User"("tenantId", "email");

-- CreateIndex
CREATE UNIQUE INDEX "User_tenantId_staffId_key" ON "User"("tenantId", "staffId");

-- AddForeignKey
ALTER TABLE "TenantEntitlement" ADD CONSTRAINT "TenantEntitlement_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Sequence" ADD CONSTRAINT "Sequence_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IdempotencyKey" ADD CONSTRAINT "IdempotencyKey_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditEvent" ADD CONSTRAINT "AuditEvent_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SystemSetting" ADD CONSTRAINT "SystemSetting_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Branch" ADD CONSTRAINT "Branch_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaxRule" ADD CONSTRAINT "TaxRule_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentAccount" ADD CONSTRAINT "PaymentAccount_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExpenseCategory" ADD CONSTRAINT "ExpenseCategory_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollPolicy" ADD CONSTRAINT "PayrollPolicy_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Staff" ADD CONSTRAINT "Staff_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceCategory" ADD CONSTRAINT "ServiceCategory_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Service" ADD CONSTRAINT "Service_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Package" ADD CONSTRAINT "Package_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Client" ADD CONSTRAINT "Client_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Appointment" ADD CONSTRAINT "Appointment_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashDrawer" ADD CONSTRAINT "CashDrawer_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DrawerMovement" ADD CONSTRAINT "DrawerMovement_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountMovement" ADD CONSTRAINT "AccountMovement_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashTransfer" ADD CONSTRAINT "CashTransfer_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryItem" ADD CONSTRAINT "InventoryItem_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryBatch" ADD CONSTRAINT "InventoryBatch_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Supplier" ADD CONSTRAINT "Supplier_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierLedger" ADD CONSTRAINT "SupplierLedger_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Purchase" ADD CONSTRAINT "Purchase_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierPayment" ADD CONSTRAINT "SupplierPayment_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierReturn" ADD CONSTRAINT "SupplierReturn_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockSettlement" ADD CONSTRAINT "StockSettlement_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvoicePayment" ADD CONSTRAINT "InvoicePayment_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommissionEvent" ADD CONSTRAINT "CommissionEvent_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvoiceRefund" ADD CONSTRAINT "InvoiceRefund_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Settlement" ADD CONSTRAINT "Settlement_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashVarianceAdjustment" ADD CONSTRAINT "CashVarianceAdjustment_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AttendanceRecord" ADD CONSTRAINT "AttendanceRecord_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeaveRecord" ADD CONSTRAINT "LeaveRecord_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BranchHoliday" ADD CONSTRAINT "BranchHoliday_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OvertimeRecord" ADD CONSTRAINT "OvertimeRecord_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollRun" ADD CONSTRAINT "PayrollRun_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollPayment" ADD CONSTRAINT "PayrollPayment_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffAllowance" ADD CONSTRAINT "StaffAllowance_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollAdjustment" ADD CONSTRAINT "PayrollAdjustment_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalaryAdvance" ADD CONSTRAINT "SalaryAdvance_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommissionRun" ADD CONSTRAINT "CommissionRun_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommissionPayment" ADD CONSTRAINT "CommissionPayment_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TipReceipt" ADD CONSTRAINT "TipReceipt_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TipAllocation" ADD CONSTRAINT "TipAllocation_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TipPayout" ADD CONSTRAINT "TipPayout_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Device" ADD CONSTRAINT "Device_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeviceLog" ADD CONSTRAINT "DeviceLog_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookingPayment" ADD CONSTRAINT "BookingPayment_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
