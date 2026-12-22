import React, { useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { useRouter } from '../context/RouterContext';
import { canAccessRoute, getDefaultRouteForRole } from '../lib/permissions';
import { detectUrlTenantManipulation, isUniversalUiRoute, routeEntitlementKey, routeFeatureKey } from '../lib/tenant';
import { NAVIGATION_GROUPS } from '../config/navigation';
import { LoginPage } from '../features/auth/LoginPage';
import { OwnerActivationPage } from '../features/auth/OwnerActivationPage';
import { AppShell } from '../components/layout/AppShell';
import { SuperAdminDashboard } from '../features/dashboard/SuperAdminDashboard';
import { AdminDashboard } from '../features/dashboard/AdminDashboard';
import { AccountantDashboard } from '../features/dashboard/AccountantDashboard';
import { StaffDashboard } from '../features/dashboard/StaffDashboard';
import { BranchManagementPage } from '../features/branches/BranchManagementPage';
import { UsersAccessPage } from '../features/users/UsersAccessPage';
import { StaffDirectoryPage } from '../features/staff/StaffDirectoryPage';
import { ServicesPackagesPage } from '../features/catalogue/ServicesPackagesPage';
import { BranchSettingsPage } from '../features/branches/BranchSettingsPage';
import { DeviceIntegrationPage } from '../features/devices/DeviceIntegrationPage';
import { AttendanceSettingsPage } from '../features/attendance/AttendanceSettingsPage';
import { POSBillingPage } from '../features/pos/POSBillingPage';
import { SalesInvoicesPage } from '../features/invoices/SalesInvoicesPage';
import { DetailedIncomeReportPage } from '../features/reports/DetailedIncomeReportPage';
import { UnpaidInvoicesPage } from '../features/invoices/UnpaidInvoicesPage';
import { ExpenseManagementPage } from '../features/expenses/ExpenseManagementPage';
import { MyBalanceSheetPage } from '../features/custody/MyBalanceSheetPage';
import { AccountSettlementPage } from '../features/custody/AccountSettlementPage';
import { StaffAttendancePage } from '../features/attendance/StaffAttendancePage';
import { LeaveManagementPage } from '../features/attendance/LeaveManagementPage';
import { ManualOvertimePage } from '../features/overtime/ManualOvertimePage';
import { PayrollPage } from '../features/payroll/PayrollPage';
import { StaffLoansPage } from '../features/payroll/StaffLoansPage';
import { StaffCommissionPage } from '../features/commission/StaffCommissionPage';
import { StaffPersonalAttendancePage } from '../features/portal/StaffPersonalAttendancePage';
import { StaffPersonalReportsPage } from '../features/portal/StaffPersonalReportsPage';
import { TipsManagementPage } from '../features/tips/TipsManagementPage';
import { TipsStatementPage } from '../features/reports/TipsStatementPage';
import { StaffPerformancePage } from '../features/reports/StaffPerformancePage';
import { BookingsPage } from '../features/bookings/BookingsPage';
import { AppointmentsPage } from '../features/appointments/AppointmentsPage';
import { ClientsPage } from '../features/clients/ClientsPage';
import { AppointmentReportPage } from '../features/reports/AppointmentReportPage';
import { InventoryPage } from '../features/inventory/InventoryPage';
import { InventoryItemsPage } from '../features/inventory/InventoryItemsPage';
import { StockInPurchasesPage } from '../features/inventory/StockInPurchasesPage';
import { SuppliersVendorsPage } from '../features/inventory/SuppliersVendorsPage';
import { StockAdjustmentsPage } from '../features/inventory/StockAdjustmentsPage';
import { InventoryReportsPage } from '../features/reports/InventoryReportsPage';
import { COGSReportPage } from '../features/reports/COGSReportPage';
import { GeneralLedgerPage } from '../features/ledger/GeneralLedgerPage';
import { ActivityLogPage } from '../features/audit/ActivityLogPage';
import { IncomeExpenseReportPage } from '../features/reports/IncomeExpenseReportPage';
import { TaxReportPage } from '../features/reports/TaxReportPage';
import { DebitCreditStatementPage } from '../features/reports/DebitCreditStatementPage';
import { DetailedExpensesReportPage } from '../features/reports/DetailedExpensesReportPage';
import { StaffSalaryReportPage } from '../features/reports/StaffSalaryReportPage';
import { StaffCommissionReportPage } from '../features/reports/StaffCommissionReportPage';
import { AttendanceOvertimeReportPage } from '../features/reports/AttendanceOvertimeReportPage';
import { ScheduledModuleView } from '../features/scaffold/ScheduledModuleView';
import { AccessDeniedView } from '../features/scaffold/AccessDeniedView';
import { ScissorLoader } from '../components/ui/ScissorLoader';

export const AppRouter: React.FC = () => {
  const { user, session, tenant, entitlement, hasFeature, isLoading } = useAuth();
  const { pathname, currentRoute, navigate } = useRouter();

  const urlTamper = user && session ? detectUrlTenantManipulation(currentRoute, tenant?.slug || user.tenantSlug) : { blocked: false };

  // Root redirect logic
  useEffect(() => {
    if (!isLoading && user && (pathname === '/' || pathname === '') && !urlTamper.blocked) {
      const defaultPath = getDefaultRouteForRole(user.role);
      navigate(defaultPath, { replace: true });
    }
  }, [isLoading, user, pathname, navigate, urlTamper.blocked]);

  // Loading screen during auth initialization
  if (isLoading) {
    return (
      <div className="min-h-screen bg-[#F5F7FB] flex items-center justify-center font-sans">
        <ScissorLoader size="lg" />
      </div>
    );
  }

  if (pathname === '/auth/reset-password') return <OwnerActivationPage />;

  // Not authenticated -> show Login
  if (!user || !session) {
    return <LoginPage />;
  }

  // Helper to render main content
  const renderContent = () => {
    // 0. Prevent cross-tenant switching or forged tenantId query parameters via URL manipulation
    if (urlTamper.blocked) {
      return <AccessDeniedView attemptedPath={currentRoute} reason={urlTamper.reason} />;
    }

    // 1. Check role & subscription feature authorization
    const featureKey = (entitlement?.entitlementMode === 'PAGE_LEVEL' ? routeEntitlementKey(pathname) : null) || routeFeatureKey(pathname);
    if (featureKey && !hasFeature(featureKey)) {
      return (
        <AccessDeniedView
          attemptedPath={pathname}
          reason={`The '${featureKey}' module is not enabled on your salon subscription plan.`}
        />
      );
    }
    if (!featureKey && !isUniversalUiRoute(pathname)) {
      return <AccessDeniedView attemptedPath={pathname} reason="This commercial route has no active entitlement mapping." />;
    }

    const isAuthorized = canAccessRoute(user, pathname);
    if (!isAuthorized) {
      return <AccessDeniedView attemptedPath={pathname} />;
    }

    // 2. Dashboards
    if (pathname === '/dashboard') {
      switch (user.role) {
        case 'SUPER_ADMIN':
          return <SuperAdminDashboard />;
        case 'ADMIN':
          return <AdminDashboard />;
        case 'ACCOUNTANT':
          return <AccountantDashboard />;
        case 'STAFF':
          return <StaffDashboard />;
      }
    }

    // 3. Admin & Operations
    if (pathname === '/admin/branches') {
      return <BranchManagementPage />;
    }
    if (pathname === '/admin/users' || pathname === '/admin/users-access') {
      return <UsersAccessPage />;
    }
    if (pathname === '/operations/staff') {
      return <StaffDirectoryPage />;
    }
    if (pathname === '/operations/services-packages') {
      return <ServicesPackagesPage />;
    }
    if (
      pathname === '/admin/branch-settings' ||
      pathname === '/admin/tax-settings' ||
      pathname === '/admin/payment-accounts'
    ) {
      return <BranchSettingsPage />;
    }
    if (pathname === '/admin/devices' || pathname === '/admin/device-settings') {
      return <DeviceIntegrationPage />;
    }
    if (pathname === '/admin/attendance-settings') {
      return <AttendanceSettingsPage />;
    }

    // 4. POS Billing & Invoices
    if (pathname === '/pos' || pathname === '/operations/pos') {
      return <POSBillingPage />;
    }
    if (pathname === '/reports/sales-invoices' || pathname === '/invoices/sales') {
      return <SalesInvoicesPage />;
    }
    if (pathname === '/reports/detailed-income' || pathname === '/reports/income-drilldown') {
      return <DetailedIncomeReportPage />;
    }
    if (pathname === '/reports/unpaid-invoices' || pathname === '/invoices/unpaid') {
      return <UnpaidInvoicesPage />;
    }

    // 5. Expenses
    if (pathname === '/accounts/expenses' || pathname === '/expenses') {
      return <ExpenseManagementPage />;
    }
    if (pathname === '/reports/detailed-expenses') {
      return <DetailedExpensesReportPage />;
    }

    // 6. Balance Sheet & Custody
    if (pathname === '/accounts/my-balance-sheet') {
      return <MyBalanceSheetPage />;
    }
    if (pathname === '/accounts/account-settlement' || pathname === '/reports/settlement-history') {
      return <AccountSettlementPage />;
    }
    if (pathname === '/reports/debit-credit' || pathname === '/reports/debit-credit-statement') {
      const tab = new URLSearchParams(currentRoute.split('?')[1] || '').get('tab');
      return <DebitCreditStatementPage key={tab || 'accounts'} initialTab={tab === 'cash' ? 'CASH_DRAWER' : 'PAYMENT_ACCOUNTS'} />;
    }
    if (pathname === '/reports/payment-accounts') {
      return <DebitCreditStatementPage />;
    }
    if (pathname === '/reports/cash-drawer') {
      return <DebitCreditStatementPage initialTab="CASH_DRAWER" />;
    }

    // 7. General Ledger & Activity Log
    if (pathname === '/accounts/ledger') {
      return <GeneralLedgerPage />;
    }
    if (pathname === '/admin/activity-log') {
      return <ActivityLogPage />;
    }

    // 8. Financial Reports
    if (pathname === '/reports/income-expense') {
      return <IncomeExpenseReportPage />;
    }
    if (pathname === '/reports/tax' || pathname === '/reports/tax-management') {
      return <TaxReportPage />;
    }

    // 9. Attendance & Overtime
    if (pathname === '/operations/attendance') {
      return <StaffAttendancePage />;
    }
    if (pathname === '/operations/leaves') {
      return <LeaveManagementPage />;
    }
    if (pathname === '/operations/manual-overtime' || pathname === '/operations/overtime') {
      return <ManualOvertimePage />;
    }
    if (
      pathname === '/reports/attendance' ||
      pathname === '/reports/attendance-overtime' ||
      pathname === '/reports/overtime'
    ) {
      return <AttendanceOvertimeReportPage />;
    }

    // 10. Payroll, Salary & Loans
    if (pathname === '/accounts/salary/generate' || pathname === '/accounts/payroll') {
      return <PayrollPage mode="GENERATE" />;
    }
    if (pathname === '/accounts/salary/manage') {
      return <PayrollPage mode="MANAGE" />;
    }
    if (pathname === '/accounts/salary/allowances') {
      return <PayrollPage mode="ALLOWANCES" />;
    }
    if (pathname === '/accounts/salary/loans' || pathname === '/accounts/staff-loans') {
      return <StaffLoansPage />;
    }
    if (pathname === '/reports/staff-salary') {
      return <StaffSalaryReportPage />;
    }

    // 11. Staff Commission
    if (pathname === '/accounts/salary/commission' || pathname === '/accounts/commission') {
      return <StaffCommissionPage />;
    }
    if (pathname === '/reports/staff-commission') {
      return <StaffCommissionReportPage />;
    }

    // 12. Staff Portal
    if (pathname === '/my-performance') {
      return <StaffDashboard />;
    }
    if (pathname === '/my-attendance') {
      return <StaffPersonalAttendancePage />;
    }
    if (pathname === '/my-reports') {
      return <StaffPersonalReportsPage />;
    }

    // 13. Tips
    if (pathname === '/accounts/tips-management' || pathname === '/accounts/tips') {
      return <TipsManagementPage />;
    }
    if (pathname === '/accounts/tips-statement' || pathname === '/reports/tips-statement' || pathname === '/reports/tips') {
      return <TipsStatementPage />;
    }
    if (pathname === '/reports/staff-performance' || pathname === '/operations/staff-performance') {
      return <StaffPerformancePage />;
    }

    // 14. Bookings, Appointments & Clients
    if (pathname === '/operations/bookings' || pathname === '/bookings') {
      return <BookingsPage />;
    }
    if (pathname === '/operations/appointments' || pathname === '/appointments') {
      return <AppointmentsPage />;
    }
    if (pathname === '/operations/clients' || pathname === '/clients') {
      return <ClientsPage />;
    }
    if (pathname === '/reports/appointments' || pathname === '/reports/appointment-audit') {
      return <AppointmentReportPage />;
    }

    // 15. Inventory
    if (pathname === '/operations/inventory' || pathname === '/inventory' || pathname === '/operations/inventory-suppliers') {
      return <InventoryItemsPage />;
    }
    if (pathname === '/operations/stock-in' || pathname === '/operations/purchases' || pathname === '/purchases') {
      return <StockInPurchasesPage />;
    }
    if (
      pathname === '/operations/suppliers' ||
      pathname === '/suppliers' ||
      pathname === '/operations/vendors' ||
      pathname === '/operations/supplier-ledger' ||
      pathname === '/operations/supplier-khata'
    ) {
      return <SuppliersVendorsPage />;
    }
    if (pathname === '/operations/stock-adjustments' || pathname === '/operations/adjustments') {
      return <StockAdjustmentsPage />;
    }
    if (
      pathname === '/reports/inventory-movement' ||
      pathname === '/reports/inventory' ||
      pathname === '/reports/stock-movement' ||
      pathname === '/reports/batches'
    ) {
      return <InventoryReportsPage />;
    }
    if (pathname === '/reports/operating-profit' || pathname === '/reports/cogs' || pathname === '/reports/cogs-report') {
      return <COGSReportPage />;
    }

    // Fallback for scheduled module
    let matchedItem: any = null;
    let matchedGroup: any = null;

    for (const group of NAVIGATION_GROUPS) {
      for (const item of group.items) {
        if (item.href === pathname) {
          matchedItem = item;
          matchedGroup = group;
          break;
        }
        if (item.children) {
          for (const child of item.children) {
            if (child.href === pathname) {
              matchedItem = child;
              matchedGroup = group;
              break;
            }
          }
          if (matchedItem) break;
        }
      }
      if (matchedItem) break;
    }

    if (matchedItem) {
      return (
        <ScheduledModuleView
          title={matchedItem.label}
          category={matchedGroup?.label || 'Operations'}
          description={matchedItem.description || `Operational management view for ${matchedItem.label}.`}
        />
      );
    }

    return <AccessDeniedView attemptedPath={pathname} />;
  };

  return <AppShell>{renderContent()}</AppShell>;
};
