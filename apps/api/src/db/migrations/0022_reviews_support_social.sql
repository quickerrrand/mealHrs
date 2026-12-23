-- EG-6 verified-purchase reviews and support cases; EG-7 saved posts and vendor follows.

CREATE TABLE IF NOT EXISTS reviews (
  id VARCHAR(128) PRIMARY KEY,
  order_id VARCHAR(128) NOT NULL UNIQUE REFERENCES orders(id),
  vendor_id VARCHAR(128) NOT NULL REFERENCES vendors(id),
  customer_id VARCHAR(128) NOT NULL REFERENCES users(id),
  rating SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment TEXT NOT NULL DEFAULT '' CHECK (char_length(comment) <= 1000),
  hidden_at TIMESTAMPTZ,
  hidden_reason TEXT,
  hidden_by VARCHAR(128),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS reviews_vendor_visible_idx ON reviews (vendor_id, created_at DESC) WHERE hidden_at IS NULL;

CREATE TABLE IF NOT EXISTS support_cases (
  id VARCHAR(128) PRIMARY KEY,
  user_id VARCHAR(128) NOT NULL REFERENCES users(id),
  order_id VARCHAR(128) REFERENCES orders(id),
  category TEXT NOT NULL CHECK (category IN ('payment', 'order_issue', 'delivery', 'account', 'other')),
  message TEXT NOT NULL CHECK (char_length(message) BETWEEN 10 AND 2000),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
  resolution TEXT CHECK (resolution IN ('refund_full', 'refund_partial', 'no_refund')),
  resolution_note TEXT,
  refund_id VARCHAR(128) REFERENCES refunds(id),
  idempotency_key UUID UNIQUE,
  resolved_by VARCHAR(128),
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK ((status = 'resolved') = (resolution IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS support_cases_user_id_idx ON support_cases (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS support_cases_status_idx ON support_cases (status, created_at);

CREATE TABLE IF NOT EXISTS saved_posts (
  user_id VARCHAR(128) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  post_id VARCHAR(160) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, post_id)
);

CREATE TABLE IF NOT EXISTS vendor_follows (
  user_id VARCHAR(128) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  vendor_id VARCHAR(128) NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, vendor_id)
);
CREATE INDEX IF NOT EXISTS vendor_follows_vendor_id_idx ON vendor_follows (vendor_id);
