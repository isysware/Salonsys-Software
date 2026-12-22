export type Role = 'SUPER_ADMIN' | 'ADMIN' | 'ACCOUNTANT' | 'STAFF';

export type PortalType = 'SUPER_ADMIN' | 'ADMIN' | 'ACCOUNTANT' | 'STAFF';

export type TenantStatus = 'TRIAL' | 'ACTIVE' | 'PAST_DUE' | 'SUSPENDED' | 'CANCELLED';

export type SubscriptionStatus =
  | 'TRIALING'
  | 'ACTIVE'
  | 'GRACE_PERIOD'
  | 'PAST_DUE'
  | 'SUSPENDED'
  | 'CANCELLED'
  | 'EXPIRED';

export interface TenantSummary {
  id: string;
  name: string;
  slug: string;
  status: TenantStatus;
  isActive: boolean;
  city?: string;
  country?: string;
  timezone?: string;
  currency?: string;
  logoUrl?: string;
  brandPrimaryColor?: string;
  suspensionReason?: string;
}

export interface TenantEntitlementSummary {
  planCode: string;
  planName?: string;
  subscriptionStatus: SubscriptionStatus;
  maxBranches: number;
  maxUsers: number;
  maxStaff: number;
  enabledFeatures: Record<string, boolean> | string[];
  entitlementMode?: 'LEGACY_MODULES' | 'PAGE_LEVEL';
  registryVersion?: number;
  pageEntitlementKeys?: string[];
  syncVersion?: number;
  trialEndsAt?: string;
  subscriptionStartsAt?: string;
  subscriptionEndsAt?: string;
  graceEndsAt?: string;
}

export interface PublicTenantContext {
  resolved: boolean;
  notFound?: boolean;
  defaultSingleTenant?: boolean;
  name: string;
  slug: string | null;
  status: TenantStatus;
  isActive: boolean;
  subscriptionStatus?: SubscriptionStatus | null;
  city?: string | null;
  country?: string | null;
  logoUrl?: string | null;
  brandPrimaryColor?: string | null;
  suspensionReason?: string | null;
}

export interface User {
  id: string;
  tenantId?: string;
  tenantSlug?: string;
  tenantName?: string;
  tenant?: TenantSummary;
  entitlement?: TenantEntitlementSummary;
  name: string;
  email: string;
  role: Role;
  branchId: string | 'ALL'; // Super Admin can have 'ALL' or specific branch within their tenant
  branchName?: string;
  staffId?: string; // Links to staff profile for STAFF role
  title: string;
  avatarUrl?: string;
  phone?: string;
  isActive: boolean;
  createdAt: string;
  password?: string;
}

export interface Session {
  user: User;
  token: string;
  loginTime: string;
  tenantId?: string;
  tenantSlug?: string;
  tenant?: TenantSummary;
  entitlement?: TenantEntitlementSummary;
  activeBranchId: string | 'ALL';
}
