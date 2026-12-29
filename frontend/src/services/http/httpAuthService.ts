// Auth adapter for the Express API (JWT access token in memory + httpOnly refresh cookie).

import { AuthServiceContract, LoginParams, PasswordResetResponse } from '../authService';
import { Session, PortalType, PublicTenantContext, User } from '@/types/auth';
import { api, clearApiCache, refreshSession, setAccessToken, setSessionExpiredHandler } from './apiClient';
import { clearSessionScopedBrowserState, extractUrlTenantSlug, getScopedStorageKey } from '@/lib/tenant';

const ACTIVE_BRANCH_KEY = 'salonos_active_branch';
const REMEMBER_ME_KEY = 'isysware_salon_remembered_id';
const LOGOUT_SIGNAL_KEY = 'salonos_logout_signal';
const LOGOUT_CHANNEL_NAME = 'salonos-auth';

const readActiveBranch = (user?: Pick<User, 'id' | 'tenantId'> | null): string | null => {
  try {
    if (!user?.tenantId || !user?.id) return null;
    return sessionStorage.getItem(getScopedStorageKey(ACTIVE_BRANCH_KEY, user));
  } catch {
    return null;
  }
};

const writeActiveBranch = (branchId: string | null, user?: Pick<User, 'id' | 'tenantId'> | null) => {
  try {
    sessionStorage.removeItem(ACTIVE_BRANCH_KEY);
    if (!user?.tenantId || !user?.id) return;
    const key = getScopedStorageKey(ACTIVE_BRANCH_KEY, user);
    if (branchId) sessionStorage.setItem(key, branchId);
    else sessionStorage.removeItem(key);
  } catch {
    /* storage unavailable — branch choice just won't survive a reload */
  }
};

class HttpAuthService implements AuthServiceContract {
  private currentSession: Session | null = null;
  private sessionListeners = new Set<(session: Session | null) => void>();
  private logoutChannel: BroadcastChannel | null = null;

  constructor() {
    setSessionExpiredHandler(() => {
      clearSessionScopedBrowserState();
      clearApiCache();
      this.setCurrentSession(null);
    });
    if (typeof window !== 'undefined') {
      if ('BroadcastChannel' in window) {
        this.logoutChannel = new BroadcastChannel(LOGOUT_CHANNEL_NAME);
        this.logoutChannel.onmessage = (event) => {
          if (event.data?.type === 'LOGOUT') this.handleRemoteLogout();
        };
      }
      window.addEventListener('storage', (event) => {
        if (event.key === LOGOUT_SIGNAL_KEY && event.newValue) this.handleRemoteLogout();
      });
    }
  }

  private restoring: Promise<Session | null> | null = null;

  onSessionChange(listener: (session: Session | null) => void): () => void {
    this.sessionListeners.add(listener);
    return () => {
      this.sessionListeners.delete(listener);
    };
  }

  async getTenantContext(tenantSlug?: string): Promise<PublicTenantContext> {
    const resolvedSlug = tenantSlug?.trim().toLowerCase() || extractUrlTenantSlug();
    return api.get<PublicTenantContext>(
      '/auth/tenant-context',
      resolvedSlug ? { tenant: resolvedSlug } : undefined,
      {
        bypassCache: true,
        headers: resolvedSlug ? { 'X-Tenant-Slug': resolvedSlug } : undefined,
      }
    );
  }

  /**
   * Restores the session on page load using the refresh cookie or valid stored access token.
   */
  restoreSession(): Promise<Session | null> {
    if (!this.restoring) {
      this.restoring = this.doRestore().finally(() => {
        this.restoring = null;
      });
    }
    return this.restoring;
  }

  private async doRestore(): Promise<Session | null> {
    const urlTenantSlug = extractUrlTenantSlug();
    const data = await refreshSession(urlTenantSlug).catch(() => null);
    if (data) {
      const session: Session = data;
      if (session.user.role === 'SUPER_ADMIN') {
        session.activeBranchId = readActiveBranch(session.user) || 'ALL';
      }
      this.setCurrentSession(session);
      return session;
    }

    // Refresh is the only authoritative page-load session restoration path.
    // Do not fall back to a per-tab access token: another tab may have logged
    // out and revoked the refresh credential while this JWT remains unexpired.
    this.clearLocalSession();
    return null;
  }

  private clearLocalSession(): void {
    clearSessionScopedBrowserState();
    clearApiCache();
    this.setCurrentSession(null);
  }

  private handleRemoteLogout(): void {
    this.clearLocalSession();
  }

  private broadcastLogout(): void {
    this.logoutChannel?.postMessage({ type: 'LOGOUT' });
    try {
      localStorage.setItem(LOGOUT_SIGNAL_KEY, String(Date.now()));
      localStorage.removeItem(LOGOUT_SIGNAL_KEY);
    } catch {
      /* storage unavailable; BroadcastChannel remains the primary mechanism */
    }
  }

  async login({ portal, identifier, password, rememberMe, tenantSlug }: LoginParams): Promise<Session> {
    clearSessionScopedBrowserState();
    clearApiCache();
    const effectiveSlug = tenantSlug?.trim().toLowerCase() || extractUrlTenantSlug();
    const session = await api.post<Session>(
      '/auth/login',
      {
        portal,
        identifier: identifier.trim(),
        password,
        ...(effectiveSlug ? { tenantSlug: effectiveSlug } : {}),
      },
      undefined,
      effectiveSlug ? { 'X-Tenant-Slug': effectiveSlug } : undefined
    );
    try {
      if (rememberMe) localStorage.setItem(REMEMBER_ME_KEY, session.user.email);
      else localStorage.removeItem(REMEMBER_ME_KEY);
    } catch {
      /* ignore */
    }
    writeActiveBranch(null, session.user);
    this.setCurrentSession(session);
    return session;
  }

  async logout(): Promise<void> {
    const prevUser = this.currentSession?.user;
    let logoutError: unknown = null;
    try {
      await api.post('/auth/logout');
    } catch (error) {
      // Local cleanup must happen even when server-side revocation is
      // unconfirmed. Re-throw so the UI can show a safe failure state instead
      // of claiming that secure logout completed.
      logoutError = error;
    } finally {
      writeActiveBranch(null, prevUser);
      clearSessionScopedBrowserState();
      clearApiCache();
      this.setCurrentSession(null);
      this.broadcastLogout();
    }
    if (logoutError) throw logoutError;
  }

  getCurrentSession(): Session | null {
    return this.currentSession;
  }

  setCurrentSession(session: Session | null): void {
    this.currentSession = session;
    setAccessToken(session?.token ?? null);
    for (const listener of this.sessionListeners) {
      listener(session);
    }
  }

  setActiveBranch(branchId: string | 'ALL'): Session | null {
    if (!this.currentSession || this.currentSession.user.role !== 'SUPER_ADMIN') return this.currentSession;
    writeActiveBranch(branchId, this.currentSession.user);
    this.setCurrentSession({ ...this.currentSession, activeBranchId: branchId });
    return this.currentSession;
  }

  getSavedRememberMeIdentifier(): string | null {
    try {
      return localStorage.getItem(REMEMBER_ME_KEY);
    } catch {
      return null;
    }
  }

  async requestPasswordReset(identifier: string, portal: PortalType): Promise<PasswordResetResponse> {
    return api.post<PasswordResetResponse>('/auth/forgot-password', { identifier, portal });
  }

  async resetPassword(token: string, password: string): Promise<void> {
    await api.post('/auth/reset-password', { token, password });
  }
}

export const httpAuthService = new HttpAuthService();
