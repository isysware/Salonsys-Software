BEGIN;
CREATE OR REPLACE FUNCTION salon_check_reference() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE row_data jsonb := to_jsonb(NEW); old_data jsonb; owner_id text; reference_id text; other_id text; i integer;
BEGIN
 IF TG_OP = 'UPDATE' THEN old_data := to_jsonb(OLD); END IF;
 owner_id := row_data->>'tenantId';
 IF TG_ARGV[0] <> '' THEN owner_id := salon_record_tenant(TG_ARGV[0], row_data->>TG_ARGV[1]); END IF;
 IF TG_OP = 'UPDATE' AND TG_ARGV[0] <> '' AND salon_record_tenant(TG_ARGV[0], old_data->>TG_ARGV[1]) IS DISTINCT FROM owner_id THEN
   RAISE EXCEPTION 'Inherited tenant ownership is immutable' USING ERRCODE='23503';
 END IF;
 IF owner_id IS NULL THEN RAISE EXCEPTION 'Invalid tenant ownership' USING ERRCODE='23503'; END IF;
 IF TG_OP = 'UPDATE' AND old_data ? 'tenantId' AND (old_data->>'tenantId') IS DISTINCT FROM owner_id THEN
   RAISE EXCEPTION 'Tenant ownership is immutable' USING ERRCODE='23503';
 END IF;
 i := 2;
 WHILE i < TG_NARGS LOOP
   reference_id := row_data->>TG_ARGV[i];
   IF reference_id IS NOT NULL AND reference_id <> '' AND NOT (TG_TABLE_NAME='Supplier' AND TG_ARGV[i]='branchId' AND reference_id='ALL') THEN
     IF reference_id = 'house' AND TG_ARGV[i] = 'staffId' AND TG_TABLE_NAME IN ('InvoiceLine', 'InvoiceLineComponent') THEN
       i := i + 2; CONTINUE;
     END IF;
     IF TG_OP='INSERT' OR (old_data->>TG_ARGV[i]) IS DISTINCT FROM reference_id THEN
       other_id := salon_record_tenant(TG_ARGV[i+1], reference_id);
       IF other_id IS DISTINCT FROM owner_id THEN RAISE EXCEPTION 'Invalid tenant reference' USING ERRCODE='23503'; END IF;
     END IF;
   END IF;
   i := i + 2;
 END LOOP;
 RETURN NEW;
END $$;

COMMIT;
