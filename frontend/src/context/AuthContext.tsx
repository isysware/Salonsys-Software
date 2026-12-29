import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { User, Session, TenantSummary, TenantEntitlementSummary } from '../types/auth';
import { Branch } from '../types/salon';
import { authService, salonService, LoginParams } from '../services';
import { clearApiCache } from '../services/http/apiClient';
import {
  clearSessionScopedBrowserState,
  getTenantStatusNotice,
  isTenantFeatureEnabled,
  TenantStatusBannerInfo,
} from '../lib/tenant';

interface AuthContextType {
  user: User | null;
  session: Session | null;
  tenant: TenantSummary | null;
  entitlement: TenantEntitlementSummary | null;
  subscriptionNotice: TenantStatusBannerInfo | null;
  hasFeature: (featureKey: string) => boolean;
  isAuthenticated: boolean;
  activeBranchId: string | 'ALL';
  allBranches: Branch[];
  currentBranch: Branch | null;
  demoDate: string;
  isDateOverridden: boolean;
  setDemoDate: (date: string) => void;
  resetDemoDate: () => Promise<void>;
  isLoading: boolean;
  login: (params: LoginParams) => Promise<Session>;
  logout: () => Promise<void>;
  refreshBranches: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [session, setSession] = useState<Session | null>(() => authService.getCurrentSession());
  const [allBranches, setAllBranches] = useState<Branch[]>([]);
  const [demoDate, setDemoDateState] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [isDateOverridden, setIsDateOverridden] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  // Load branches (Super Admin receives all; branch managers/staff only their assigned branch)
  const refreshBranches = useCallback(async () => {
    try {
      const branches = await salonService.getBranches();
      const branchList = Array.isArray(branches) ? branches : [];
      const current = authService.getCurrentSession();
      if (current && current.user.role !== 'SUPER_ADMIN') {
        const myBranch = branchList.filter((b) => b.id === current.user.branchId);
        setAllBranches(myBranch.length > 0 ? myBranch : branchList);
      } else {
        setAllBranches(branchList);
      }
    } catch (err) {
      console.error('Failed to load branches:', err);
      setAllBranches([]);
    }
  }, []);

  // Business (operating) date: from the API in live mode, from the demo store offline.
  const refreshBusinessDate = useCallback(async () => {
    try {
      if (salonService.getSystemDateInfo) {
        const info = await salonService.getSystemDateInfo();
        setDemoDateState(info.date);
        setIsDateOverridden(Boolean(info.isOverridden));
      } else {
        const d = await salonService.getSystemDate();
        setDemoDateState(d);
        const today = new Date().toLocaleDateString('en-CA');
        setIsDateOverridden(d !== today);
      }
    } catch (err) {
      console.error('Failed to load the business date:', err);
    }
  }, []);

  // Periodic 60s check when authenticated to ensure midnight rollover occurs automatically
  useEffect(() => {
    if (!session) return;
    const interval = setInterval(() => {
      refreshBusinessDate();
    }, 60000);
    return () => clearInterval(interval);
  }, [session, refreshBusinessDate]);

  useEffect(() => {
    if (!authService.onSessionChange) return;
    return authService.onSessionChange((nextSession) => {
      setSession(nextSession);
      if (!nextSession) {
        setAllBranches([]);
      }
    });
  }, []);

  useEffect(() => {
    const init = async () => {
      setIsLoading(true);
      // API mode: rebuild the session from the httpOnly refresh cookie before anything else.
      const current = authService.restoreSession
        ? await authService.restoreSession()
        : authService.getCurrentSession();
      setSession(current);
      if (current) {
        await refreshBranches();
        await refreshBusinessDate();
      } else {
        setAllBranches([]);
      }
      setIsLoading(false);
    };
    init();
  }, [refreshBranches, refreshBusinessDate]);

  const setDemoDate = (_newDate: string) => {
    console.warn('Operational system date is permanently locked to live Asia/Karachi time.');
  };

  const resetDemoDate = async (): Promise<void> => {
    await refreshBusinessDate();
  };

  const login = async (params: LoginParams): Promise<Session> => {
    setIsLoading(true);
    try {
      setAllBranches([]);
      clearApiCache();
      clearSessionScopedBrowserState();
      const newSession = await authService.login(params);
      setSession(newSession);
      await refreshBranches();
      await refreshBusinessDate();
      return newSession;
    } finally {
      setIsLoading(false);
    }
  };

  const logout = async (): Promise<void> => {
    setIsLoading(true);
    try {
      await authService.logout();
    } finally {
      // HttpAuthService clears local state even when server-side revocation
      // fails; mirror that state here before propagating any safe error.
      setSession(null);
      setAllBranches([]);
      clearApiCache();
      clearSessionScopedBrowserState();
      setIsLoading(false);
    }
  };

  const user = session ? session.user : null;
  const tenant = session?.tenant || user?.tenant || null;
  const entitlement = session?.entitlement || user?.entitlement || null;
  const subscriptionNotice = getTenantStatusNotice(tenant, entitlement);
  const hasFeature = useCallback(
    (featureKey: string) => isTenantFeatureEnabled(entitlement, featureKey),
    [entitlement]
  );
  const isAuthenticated = Boolean(session && user);
  const activeBranchId = (session && session.user.role === 'SUPER_ADMIN')
    ? 'ALL'
    : (session?.user?.branchId || '');
  const currentBranch =
    activeBranchId === 'ALL'
      ? null
      : allBranches.find((b) => b.id === activeBranchId) || null;

  return (
    <AuthContext.Provider
      value={{
        user,
        session,
        tenant,
        entitlement,
        subscriptionNotice,
        hasFeature,
        isAuthenticated,
        activeBranchId,
        allBranches,
        currentBranch,
        demoDate,
        isDateOverridden,
        setDemoDate,
        resetDemoDate,
        isLoading,
        login,
        logout,
        refreshBranches,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextType {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
