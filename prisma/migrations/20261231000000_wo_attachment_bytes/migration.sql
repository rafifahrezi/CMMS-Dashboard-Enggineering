-- Store Work Order attachment binaries directly in PostgreSQL (bytea).
-- Existing local/test data had no attachments; fail loudly if legacy rows exist.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "wo_attachments") THEN
    RAISE EXCEPTION 'wo_attachments contains legacy file-backed rows; migrate them to bytea before applying';
  END IF;
END $$;

ALTER TABLE "wo_attachments" DROP COLUMN "storage_key";
ALTER TABLE "wo_attachments" ADD COLUMN "data" BYTEA NOT NULL;
