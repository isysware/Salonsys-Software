import { PortalType, PublicTenantContext, Session } from '../types/auth';

export interface LoginParams {
  portal: PortalType;
  identifier: string;
  password: string;
  rememberMe: boolean;
  tenantSlug?: string;
}

export interface PasswordResetResponse {
  success: boolean;
  message: string;
  simulatedToken?: string;
  userEmail: string;
}

export interface AuthServiceContract {
  getTenantContext(tenantSlug?: string): Promise<PublicTenantContext>;
  login(params: LoginParams): Promise<Session>;
  logout(): Promise<void>;
  getCurrentSession(): Session | null;
  setCurrentSession(session: Session | null): void;
  setActiveBranch(branchId: string | 'ALL'): Session | null;
  getSavedRememberMeIdentifier(): string | null;
  requestPasswordReset(identifier: string, portal: PortalType): Promise<PasswordResetResponse>;
  resetPassword(token: string, password: string): Promise<void>;
  /** API adapter only: rebuilds the session on page load (refresh cookie). */
  restoreSession?(): Promise<Session | null>;
  onSessionChange?(listener: (session: Session | null) => void): () => void;
}
