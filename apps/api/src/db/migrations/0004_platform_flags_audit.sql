-- C-6: persisted platform flags (checkout killswitch). M-1: append-only audit log.

CREATE TABLE IF NOT EXISTS platform_flags (
  key TEXT PRIMARY KEY,
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  reason TEXT,
  updated_by VARCHAR(128),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
INSERT INTO platform_flags (key, enabled) VALUES ('checkout_frozen', FALSE) ON CONFLICT (key) DO NOTHING;

ALTER TABLE audit_logs ALTER COLUMN timestamp TYPE TIMESTAMPTZ USING timestamp AT TIME ZONE 'UTC';
ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS actor_user_id VARCHAR(128);
CREATE INDEX IF NOT EXISTS audit_logs_timestamp_idx ON audit_logs (timestamp DESC);

-- Rows can be added, never changed or removed. TRUNCATE (dev seed only) does not fire row triggers.
CREATE OR REPLACE FUNCTION audit_logs_reject_change() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS audit_logs_append_only ON audit_logs;
CREATE TRIGGER audit_logs_append_only BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION audit_logs_reject_change();
