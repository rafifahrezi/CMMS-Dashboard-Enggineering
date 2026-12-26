-- PM permissions (pm:*). Idempotent; no legacy permission codes.
INSERT INTO "permissions" ("code", "module", "action", "description", "created_at", "updated_at")
VALUES
  ('pm:read', 'pm', 'read', 'View PM templates, schedules and history within scope', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('pm:template-manage', 'pm', 'template-manage', 'Create, update, version and publish PM checklist templates', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('pm:schedule-create', 'pm', 'schedule-create', 'Create PM schedules from published templates', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('pm:schedule-update', 'pm', 'schedule-update', 'Update PM schedule configuration', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('pm:schedule-approve', 'pm', 'schedule-approve', 'Approve or reject pending PM schedule changes', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('pm:reschedule', 'pm', 'reschedule', 'Reschedule PM with mandatory reason', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('pm:generate', 'pm', 'generate', 'Generate due PM work orders', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO NOTHING;

INSERT INTO "role_permissions" ("role_id", "permission_id")
SELECT r."id", p."id"
FROM (VALUES
  ('ADMIN', 'pm:read'),
  ('ADMIN', 'pm:template-manage'),
  ('ADMIN', 'pm:schedule-create'),
  ('ADMIN', 'pm:schedule-update'),
  ('ADMIN', 'pm:reschedule'),
  ('ADMIN', 'pm:generate'),
  ('CHIEF', 'pm:read'),
  ('CHIEF', 'pm:template-manage'),
  ('CHIEF', 'pm:schedule-create'),
  ('CHIEF', 'pm:schedule-update'),
  ('CHIEF', 'pm:schedule-approve'),
  ('CHIEF', 'pm:reschedule'),
  ('CHIEF', 'pm:generate'),
  ('BUILDING_MANAGER', 'pm:read'),
  ('BUILDING_MANAGER', 'pm:schedule-approve'),
  ('SUPERVISOR', 'pm:read'),
  ('SUPERVISOR', 'pm:schedule-create'),
  ('SUPERVISOR', 'pm:schedule-update'),
  ('SUPERVISOR', 'pm:reschedule'),
  ('TECHNICIAN', 'pm:read')
) AS m("role_code", "perm_code")
JOIN "roles" r ON r."code" = m."role_code"
JOIN "permissions" p ON p."code" = m."perm_code"
ON CONFLICT ("role_id", "permission_id") DO NOTHING;
