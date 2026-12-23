-- EG-1 / EG-8 / EG-16: in-app notifications, persisted reconciliation runs and draft payout batches.

/* ------------------------------ notifications ----------------------------- */

CREATE TABLE notifications (
  id VARCHAR(128) PRIMARY KEY DEFAULT gen_random_uuid()::TEXT,
  user_id VARCHAR(128) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  order_id VARCHAR(128) REFERENCES orders(id),
  -- The outbox event that created it: one notification per (event, user), so worker retries never duplicate.
  source_key TEXT NOT NULL,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (source_key, user_id)
);
CREATE INDEX notifications_user_created_idx ON notifications (user_id, created_at DESC);

/* -------------------------- reconciliation_runs --------------------------- */

CREATE TABLE reconciliation_runs (
  id VARCHAR(128) PRIMARY KEY DEFAULT gen_random_uuid()::TEXT,
  run_date DATE NOT NULL UNIQUE, -- the UTC day reconciled
  mode TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('running','ok','mismatches','error')),
  mismatch_count INTEGER NOT NULL DEFAULT 0,
  mismatches JSONB NOT NULL DEFAULT '[]'::JSONB,
  error TEXT,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at TIMESTAMPTZ
);

/* ------------------------------ payout batches ---------------------------- */

-- Drafts only: no money moves until the settlement model is approved (OD-1).
CREATE TABLE payout_batches (
  id VARCHAR(128) PRIMARY KEY DEFAULT gen_random_uuid()::TEXT,
  idempotency_key UUID NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft')),
  total_kobo BIGINT NOT NULL CHECK (total_kobo >= 0),
  currency CHAR(3) NOT NULL DEFAULT 'NGN' CHECK (currency = 'NGN'),
  created_by VARCHAR(128) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE payout_lines (
  id VARCHAR(128) PRIMARY KEY DEFAULT gen_random_uuid()::TEXT,
  batch_id VARCHAR(128) NOT NULL REFERENCES payout_batches(id),
  vendor_id VARCHAR(128) NOT NULL REFERENCES vendors(id),
  amount_kobo BIGINT NOT NULL CHECK (amount_kobo > 0),
  currency CHAR(3) NOT NULL DEFAULT 'NGN' CHECK (currency = 'NGN'),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (batch_id, vendor_id)
);
CREATE INDEX payout_lines_vendor_idx ON payout_lines (vendor_id, created_at DESC);
