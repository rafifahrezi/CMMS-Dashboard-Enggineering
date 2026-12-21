-- Non-destructive: nullable audit context columns for request tracing and outcome.
ALTER TABLE "audit_logs" ADD COLUMN "request_id" TEXT;
ALTER TABLE "audit_logs" ADD COLUMN "result" TEXT;

CREATE INDEX "audit_logs_request_id_idx" ON "audit_logs"("request_id");
