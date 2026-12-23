-- EG-5 onboarding applications; LEG-07 bank account numbers encrypted at rest.
-- SQL cannot use the app key, so this migration only adds the columns and copies the last 4 digits.
-- encryptLegacyBankDetails() (src/services/crypto.ts), run by runMigrations() after the SQL files, encrypts any
-- remaining plaintext account_number into account_number_ciphertext and sets account_number to NULL. Idempotent.

ALTER TABLE vendors ADD COLUMN IF NOT EXISTS account_number_ciphertext TEXT;
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS account_number_last4 CHAR(4);
ALTER TABLE vendors ADD CONSTRAINT vendors_account_number_last4_check
  CHECK (account_number_last4 IS NULL OR account_number_last4 ~ '^[0-9]{4}$');
UPDATE vendors SET account_number_last4 = right(account_number, 4)
  WHERE account_number ~ '^[0-9]{4,}$' AND account_number_last4 IS NULL;

CREATE TABLE IF NOT EXISTS vendor_applications (
  id VARCHAR(128) PRIMARY KEY,
  user_id VARCHAR(128) NOT NULL REFERENCES users(id),
  vendor_id VARCHAR(128) NOT NULL UNIQUE REFERENCES vendors(id),
  status TEXT NOT NULL DEFAULT 'submitted'
    CHECK (status IN ('submitted', 'approved', 'rejected', 'changes_requested')),
  area_ids JSONB NOT NULL DEFAULT '[]',
  review_note TEXT,
  reviewed_by VARCHAR(128),
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS vendor_applications_user_id_idx ON vendor_applications (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS vendor_applications_status_idx ON vendor_applications (status);
