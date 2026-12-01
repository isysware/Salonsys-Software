-- Settlement.destinationVaultId stores logical destination labels (e.g. admin-<branchId>, vault-<branchId>)
-- or a branch-owned CashDrawer ID. Exclude destinationVaultId from mandatory CashDrawer lookup in the trigger
-- while preserving strict tenant integrity on branchId, drawerId, varianceAdjustmentRecordId, and successorDrawerId.
DROP TRIGGER IF EXISTS "Settlement_tenant_integrity" ON "Settlement";
CREATE TRIGGER "Settlement_tenant_integrity"
BEFORE INSERT OR UPDATE ON "Settlement"
FOR EACH ROW EXECUTE FUNCTION salon_check_reference(
  '', '',
  'branchId', 'Branch',
  'drawerId', 'CashDrawer',
  'varianceAdjustmentRecordId', 'CashVarianceAdjustment',
  'successorDrawerId', 'CashDrawer'
);
