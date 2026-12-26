-- Work Order permissions (wo:*). Idempotent; legacy work_order.* rows untouched.
INSERT INTO "permissions" ("code", "module", "action", "description", "created_at", "updated_at")
VALUES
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
  ('ADMIN', 'wo:read'),
  ('ADMIN', 'wo:cost-read'),
  ('ADMIN', 'wo:correct'),
  ('CHIEF', 'wo:read'),
  ('CHIEF', 'wo:cost-read'),
  ('CHIEF', 'wo:create'),
  ('CHIEF', 'wo:update'),
  ('CHIEF', 'wo:assign'),
  ('CHIEF', 'wo:verify'),
  ('CHIEF', 'wo:close'),
  ('CHIEF', 'wo:close-any'),
  ('CHIEF', 'wo:cancel'),
  ('CHIEF', 'wo:cancel-any'),
  ('CHIEF', 'wo:approve'),
  ('CHIEF', 'wo:correct'),
  ('BUILDING_MANAGER', 'wo:read'),
  ('BUILDING_MANAGER', 'wo:cost-read'),
  ('BUILDING_MANAGER', 'wo:approve'),
  ('SUPERVISOR', 'wo:read'),
  ('SUPERVISOR', 'wo:cost-read'),
  ('SUPERVISOR', 'wo:create'),
  ('SUPERVISOR', 'wo:update'),
  ('SUPERVISOR', 'wo:assign'),
  ('SUPERVISOR', 'wo:verify'),
  ('SUPERVISOR', 'wo:close'),
  ('SUPERVISOR', 'wo:cancel'),
  ('TECHNICIAN', 'wo:read'),
  ('TECHNICIAN', 'wo:execute')
) AS m("role_code", "perm_code")
JOIN "roles" r ON r."code" = m."role_code"
JOIN "permissions" p ON p."code" = m."perm_code"
ON CONFLICT ("role_id", "permission_id") DO NOTHING;
