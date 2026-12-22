ALTER TABLE "TenantEntitlement" ADD COLUMN "entitlementMode" TEXT NOT NULL DEFAULT 'LEGACY_MODULES';
ALTER TABLE "TenantEntitlement" ADD COLUMN "registryVersion" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "TenantEntitlement" ADD COLUMN "pageEntitlementKeys" JSONB NOT NULL DEFAULT '[]';
ALTER TABLE "TenantEntitlement" ADD COLUMN "sourcePlanVersionId" TEXT;
