-- ADMIN full Work Order + Work Request access (explicit grants, no wildcard).
-- Idempotent. Seed sync will keep the same matrix.

INSERT INTO "permissions" ("code", "module", "action", "description", "created_at", "updated_at")
VALUES
  ('work_request.view', 'work_request', 'view', 'View work requests', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('work_request.create', 'work_request', 'create', 'Create work requests', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('work_request.triage', 'work_request', 'triage', 'Triage work requests', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('work_request.approve', 'work_request', 'approve', 'Approve work requests', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('work_request.convert', 'work_request', 'convert', 'Convert work request to work order', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('wr:read', 'work_request', 'read', 'View work requests', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('wr:create', 'work_request', 'create', 'Create work requests', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('wr:update-own', 'work_request', 'update-own', 'Update own work requests', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('wr:correct', 'work_request', 'correct', 'Correct work request data', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('wr:triage', 'work_request', 'triage', 'Triage work requests', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('wr:convert', 'work_request', 'convert', 'Convert work request to work order', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('wr:export', 'work_request', 'export', 'Export work requests', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('wr:history', 'work_request', 'history', 'View work request history', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('wo:read', 'work_order', 'read', 'View work orders within scope', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('wo:cost-read', 'work_order', 'cost-read', 'View work order cost and approval data', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('wo:create', 'work_order', 'create', 'Create work orders', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('wo:update', 'work_order', 'update', 'Update work order plan and checklist', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('wo:assign', 'work_order', 'assign', 'Assign or reassign work orders', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('wo:execute', 'work_order', 'execute', 'Execute assigned work orders', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('wo:verify', 'work_order', 'verify', 'Verify or return completed work orders', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('wo:close', 'work_order', 'close', 'Close normal work orders', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('wo:close-any', 'work_order', 'close-any', 'Close work orders requiring approval', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('wo:cancel', 'work_order', 'cancel', 'Cancel open or assigned work orders', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('wo:cancel-any', 'work_order', 'cancel-any', 'Cancel in-progress work orders', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('wo:approve', 'work_order', 'approve', 'Decide work order cost or shutdown approvals', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('wo:correct', 'work_order', 'correct', 'Correct work order data with reason', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO NOTHING;

INSERT INTO "role_permissions" ("role_id", "permission_id")
SELECT r."id", p."id"
FROM (VALUES
  ('ADMIN', 'work_request.view'),
  ('ADMIN', 'work_request.create'),
  ('ADMIN', 'work_request.triage'),
  ('ADMIN', 'work_request.approve'),
  ('ADMIN', 'work_request.convert'),
  ('ADMIN', 'wr:read'),
  ('ADMIN', 'wr:create'),
  ('ADMIN', 'wr:update-own'),
  ('ADMIN', 'wr:correct'),
  ('ADMIN', 'wr:triage'),
  ('ADMIN', 'wr:convert'),
  ('ADMIN', 'wr:export'),
  ('ADMIN', 'wr:history'),
  ('ADMIN', 'wo:read'),
  ('ADMIN', 'wo:cost-read'),
  ('ADMIN', 'wo:create'),
  ('ADMIN', 'wo:update'),
  ('ADMIN', 'wo:assign'),
  ('ADMIN', 'wo:execute'),
  ('ADMIN', 'wo:verify'),
  ('ADMIN', 'wo:close'),
  ('ADMIN', 'wo:close-any'),
  ('ADMIN', 'wo:cancel'),
  ('ADMIN', 'wo:cancel-any'),
  ('ADMIN', 'wo:approve'),
  ('ADMIN', 'wo:correct')
) AS m("role_code", "perm_code")
JOIN "roles" r ON r."code" = m."role_code"
JOIN "permissions" p ON p."code" = m."perm_code"
ON CONFLICT ("role_id", "permission_id") DO NOTHING;
