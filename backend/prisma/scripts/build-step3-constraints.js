// Generates additive PostgreSQL ownership constraints, independent of request middleware.
import { Prisma } from '@prisma/client';
import { mkdirSync, writeFileSync } from 'node:fs';
import { references } from '../../src/lib/tenantPrisma.js';
import { TENANT_OWNED_MODELS } from '../../src/lib/tenantModels.js';
const models = Prisma.dmmf.datamodel.models;
const parents = { RefreshToken: ['User','userId'], PasswordResetToken: ['User','userId'], StaffCompensationHistory: ['Staff','staffId'], PackageComponent: ['Package','packageId'], AppointmentItem: ['Appointment','appointmentId'], AppointmentPackageComponent: ['AppointmentItem','appointmentItemId'], AppointmentReschedule: ['Appointment','appointmentId'], PurchaseLine: ['Purchase','purchaseId'], SupplierReturnLine: ['SupplierReturn','returnId'], StockSettlementLine: ['StockSettlement','settlementId'], InvoiceLine: ['Invoice','invoiceId'], InvoiceLineComponent: ['InvoiceLine','lineId'], InvoiceLineBatch: ['InvoiceLine','lineId'], RefundLine: ['InvoiceRefund','refundId'], AttendancePunch: ['AttendanceRecord','recordId'], AttendanceCorrection: ['AttendanceRecord','recordId'], Payslip: ['PayrollRun','runId'], AdvanceRecovery: ['SalaryAdvance','advanceId'], CommissionStatement: ['CommissionRun','runId'], BookingItem: ['Booking','bookingId'], BookingHistory: ['Booking','bookingId'] };
let sql = `BEGIN;
CREATE FUNCTION salon_record_tenant(table_name text, row_id text) RETURNS text LANGUAGE plpgsql STABLE AS $$
DECLARE result text;
BEGIN
 CASE table_name
`;
for (const m of models) {
  if (TENANT_OWNED_MODELS.has(m.name) && m.fields.some(f => f.name === 'id')) sql += ` WHEN '${m.name}' THEN SELECT "tenantId" INTO result FROM "${m.name}" WHERE id = row_id;\n`;
  else if (parents[m.name]) {
    const [p,f] = parents[m.name];
    sql += ` WHEN '${m.name}' THEN SELECT salon_record_tenant('${p}', "${f}") INTO result FROM "${m.name}" WHERE id = row_id;\n`;
  }
}
sql += ` ELSE RAISE EXCEPTION 'Unknown ownership model'; END CASE;
 RETURN result;
END $$;
CREATE FUNCTION salon_check_reference() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE row_data jsonb := to_jsonb(NEW); old_data jsonb; owner_id text; reference_id text; other_id text; i integer;
BEGIN
 IF TG_OP = 'UPDATE' THEN old_data := to_jsonb(OLD); END IF;
 owner_id := row_data->>'tenantId';
 IF TG_ARGV[0] <> '' THEN owner_id := salon_record_tenant(TG_ARGV[0], row_data->>TG_ARGV[1]); END IF;
 IF owner_id IS NULL THEN RAISE EXCEPTION 'Invalid tenant ownership' USING ERRCODE='23503'; END IF;
 IF TG_OP = 'UPDATE' AND old_data ? 'tenantId' AND (old_data->>'tenantId') IS DISTINCT FROM owner_id THEN
   RAISE EXCEPTION 'Tenant ownership is immutable' USING ERRCODE='23503';
 END IF;
 i := 2;
 WHILE i < TG_NARGS LOOP
   reference_id := row_data->>TG_ARGV[i];
   IF reference_id IS NOT NULL AND reference_id <> '' AND NOT (TG_TABLE_NAME='Supplier' AND TG_ARGV[i]='branchId' AND reference_id='ALL') THEN
     IF TG_OP='INSERT' OR (old_data->>TG_ARGV[i]) IS DISTINCT FROM reference_id THEN
       other_id := salon_record_tenant(TG_ARGV[i+1], reference_id);
       IF other_id IS DISTINCT FROM owner_id THEN RAISE EXCEPTION 'Invalid tenant reference' USING ERRCODE='23503'; END IF;
     END IF;
   END IF;
   i := i + 2;
 END LOOP;
 RETURN NEW;
END $$;
`;
for (const m of models.filter(m => TENANT_OWNED_MODELS.has(m.name) || parents[m.name])) {
  const refs = { ...references };
  for (const f of m.fields) if (f.kind === 'object' && f.type !== 'Tenant' && f.relationFromFields?.length === 1) refs[f.relationFromFields[0]] = f.type;
  if (m.name === 'Service') refs.categoryId = 'ServiceCategory';
  if (['InventoryBatch','StockMovement','PurchaseLine','SupplierReturnLine','StockSettlementLine'].includes(m.name)) refs.itemId = 'InventoryItem';
  const pairs = m.fields.filter(f => f.kind !== 'object' && refs[f.name] && !(m.name === 'AuditEvent' && f.name === 'branchId')).flatMap(f => [f.name, refs[f.name]]);
  const args = [...(parents[m.name] || ['', '']), ...pairs].map(v => `'${v}'`).join(',');
  sql += `CREATE TRIGGER "${m.name}_tenant_integrity" BEFORE INSERT OR UPDATE ON "${m.name}" FOR EACH ROW EXECUTE FUNCTION salon_check_reference(${args});\n`;
}
sql += `CREATE FUNCTION salon_check_shared_branch() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF salon_record_tenant('Branch', NEW."A") IS DISTINCT FROM salon_record_tenant(TG_ARGV[0], NEW."B") THEN
   RAISE EXCEPTION 'Invalid shared branch ownership' USING ERRCODE='23503';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER payment_branch_tenant BEFORE INSERT OR UPDATE ON "_PaymentBranches" FOR EACH ROW EXECUTE FUNCTION salon_check_shared_branch('PaymentAccount');
CREATE TRIGGER tax_branch_tenant BEFORE INSERT OR UPDATE ON "_TaxBranches" FOR EACH ROW EXECUTE FUNCTION salon_check_shared_branch('TaxRule');
COMMIT;
`;
const path = 'prisma/migrations/20261201000003_tenant_reference_constraints';
mkdirSync(path, { recursive: true });
writeFileSync(path + '/migration.sql', sql);
console.log('Generated independent tenant ownership triggers for 75 models and two shared-branch tables.');
