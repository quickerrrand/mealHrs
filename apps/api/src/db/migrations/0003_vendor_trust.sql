-- C-12: new kitchens start unverified, pending review and unrated. Existing rows keep their values.

ALTER TABLE vendors ALTER COLUMN verified SET DEFAULT FALSE;
ALTER TABLE vendors ALTER COLUMN status SET DEFAULT 'pending_review';
ALTER TABLE vendors ALTER COLUMN rating DROP DEFAULT;
ALTER TABLE vendors ALTER COLUMN rating DROP NOT NULL;
ALTER TABLE vendors ALTER COLUMN created_at TYPE TIMESTAMPTZ USING created_at AT TIME ZONE 'UTC';
ALTER TABLE vendors ADD CONSTRAINT vendors_status_check CHECK (status IN ('approved', 'pending_review', 'paused'));
ALTER TABLE vendors ADD CONSTRAINT vendors_rating_check CHECK (rating IS NULL OR rating ~ '^[0-5](\.[0-9])?$');
-- A hygiene certificate only counts once an admin has checked the evidence.
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS hygiene_cert_number TEXT;
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS hygiene_cert_verified_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS vendors_status_idx ON vendors (status);
