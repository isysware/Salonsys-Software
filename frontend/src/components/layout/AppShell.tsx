import React, { useState } from 'react';
import { Sidebar } from './Sidebar';
import { Header } from './Header';
import { MobileDrawer } from './MobileDrawer';
import { useRouter } from '../../context/RouterContext';
import { useAuth } from '../../context/AuthContext';
import { AlertTriangle } from 'lucide-react';

interface AppShellProps {
  children: React.ReactNode;
}

export const AppShell: React.FC<AppShellProps> = ({ children }) => {
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [isMobileDrawerOpen, setIsMobileDrawerOpen] = useState(false);
  const { pathname } = useRouter();
  const { subscriptionNotice } = useAuth();

  // Generate dynamic breadcrumbs based on pathname
  const generateBreadcrumbs = () => {
    const parts = pathname.split('/').filter(Boolean);
    if (parts.length === 0) {
      return [{ label: 'Workspace' }, { label: 'Dashboard' }];
    }

    const breadcrumbs = [];
    const firstPart = parts[0];

    const categoryMap: Record<string, string> = {
      dashboard: 'Workspace',
      pos: 'Workspace',
      operations: 'Operations',
      accounts: 'Accounts & Finance',
      reports: 'Reporting & Analytics',
      admin: 'Administration',
      'my-performance': 'My Workspace',
      'my-attendance': 'My Workspace',
      'my-reports': 'My Workspace',
    };

    if (categoryMap[firstPart]) {
      breadcrumbs.push({ label: categoryMap[firstPart] });
    }

    // Capitalize and format leaf title
    const leaf = parts[parts.length - 1];
    const specialTitles: Record<string, string> = {
      generate: 'Generate Salary',
      manage: 'Manage Salaries',
      allowances: 'Allowances & Adjustments',
      loans: 'Loan Management',
      commission: 'Staff Commission',
      payroll: 'Generate Salary',
      'staff-loans': 'Loan Management',
    };
    const leafTitle = specialTitles[leaf] || leaf
      .split('-')
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ');

    breadcrumbs.push({ label: leafTitle });
    return breadcrumbs;
  };

  return (
    <div className={`min-h-screen flex bg-[#FAF8F9] text-[#18191B] max-w-full overflow-x-hidden relative ${pathname === '/pos' ? 'lg:h-screen lg:overflow-hidden' : ''}`}>
      {/* Desktop Sidebar */}
      <div className={`hidden lg:block shrink-0 ${isSidebarCollapsed ? 'w-20' : 'w-72'} transition-all duration-200 relative z-20`}>
        <div className={`fixed inset-y-0 left-0 z-20 ${isSidebarCollapsed ? 'w-20' : 'w-72'} transition-all duration-200`}>
          <Sidebar isCollapsed={isSidebarCollapsed} />
        </div>
      </div>

      {/* Mobile Drawer */}
      <MobileDrawer
        isOpen={isMobileDrawerOpen}
        onClose={() => setIsMobileDrawerOpen(false)}
      />

      {/* Main Viewport */}
      <div className={`flex-1 flex flex-col min-w-0 max-w-full overflow-x-hidden ${pathname === '/pos' ? 'h-screen max-h-screen overflow-hidden' : ''}`}>
        <Header
          isSidebarCollapsed={isSidebarCollapsed}
          onToggleSidebar={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
          onOpenMobileDrawer={() => setIsMobileDrawerOpen(true)}
          breadcrumbs={generateBreadcrumbs()}
        />

        {subscriptionNotice && (
          <div
            role="status"
            className={`px-4 sm:px-6 py-2 text-xs font-medium flex items-center gap-2 border-b ${
              subscriptionNotice.severity === 'error'
                ? 'bg-rose-50 text-rose-800 border-rose-200'
                : 'bg-amber-50 text-amber-900 border-amber-200'
            }`}
          >
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span className="font-semibold">{subscriptionNotice.title}:</span>
            <span>{subscriptionNotice.message}</span>
          </div>
        )}

        <main className={`flex-1 w-full min-w-0 max-w-full bg-transparent relative ${pathname === '/pos' ? 'p-2 sm:p-2.5 min-h-0 flex flex-col overflow-hidden' : 'px-3 sm:px-5 lg:px-6 py-3 sm:py-5 overflow-x-hidden'}`}>
          {children}
        </main>
      </div>
    </div>
  );
};
