-- Report permissions (report:*). Idempotent; legacy report.view/report.export rows untouched.
INSERT INTO "permissions" ("code", "module", "action", "description", "created_at", "updated_at")
VALUES
  ('report:read', 'report', 'read', 'Run reports within authorized scope', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('report:read-self', 'report', 'read-self', 'Run own technician performance report', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('report:export', 'report', 'export', 'Export reports as CSV', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO NOTHING;

INSERT INTO "role_permissions" ("role_id", "permission_id")
SELECT r."id", p."id"
FROM (VALUES
  ('ADMIN', 'report:read'),
  ('ADMIN', 'report:export'),
  ('CHIEF', 'report:read'),
  ('CHIEF', 'report:export'),
  ('BUILDING_MANAGER', 'report:read'),
  ('BUILDING_MANAGER', 'report:export'),
  ('SUPERVISOR', 'report:read'),
  ('SUPERVISOR', 'report:export'),
  ('TECHNICIAN', 'report:read-self')
) AS m("role_code", "perm_code")
JOIN "roles" r ON r."code" = m."role_code"
JOIN "permissions" p ON p."code" = m."perm_code"
ON CONFLICT ("role_id", "permission_id") DO NOTHING;
