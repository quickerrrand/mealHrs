-- C-4 / C-7 / H-3 / H-4 / H-14 / H-22 / H-26 / M-4 / L-2: orders in kobo with domain status vocab,
-- line items with price snapshots, append-only order events and ledger, payments, refunds, outbox.

/* ------------------------------- orders -------------------------------- */

ALTER TABLE orders
  ADD COLUMN currency CHAR(3) NOT NULL DEFAULT 'NGN',
  ADD COLUMN subtotal_kobo BIGINT,
  ADD COLUMN delivery_fee_kobo BIGINT,
  ADD COLUMN service_fee_kobo BIGINT,
  ADD COLUMN tip_kobo BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN total_kobo BIGINT,
  ADD COLUMN ordering_mode TEXT NOT NULL DEFAULT 'immediate',
  ADD COLUMN meal_drop_id VARCHAR(128) REFERENCES meal_drops(id),
  ADD COLUMN area_id VARCHAR(128),
  ADD COLUMN order_status TEXT,
  ADD COLUMN cutlery BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN delivery_note TEXT,
  ADD COLUMN fulfillment_window TEXT NOT NULL DEFAULT '',
  ADD COLUMN payment_provider TEXT,
  ADD COLUMN idempotency_key UUID,
  ADD COLUMN pickup_code TEXT,
  ADD COLUMN updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

UPDATE orders SET
  subtotal_kobo = subtotal_ngn::BIGINT * 100,
  delivery_fee_kobo = delivery_fee_ngn::BIGINT * 100,
  service_fee_kobo = packaging_fee_ngn::BIGINT * 100,
  total_kobo = total_ngn::BIGINT * 100;

-- Old fulfillment vocab -> domain FulfillmentStatus.
UPDATE orders SET fulfillment_status = CASE fulfillment_status
  WHEN 'received' THEN 'scheduled'
  WHEN 'preparing' THEN 'preparing'
  WHEN 'ready' THEN 'ready_for_dispatch'
  WHEN 'dispatched' THEN 'out_for_delivery'
  WHEN 'delivered' THEN 'delivered'
  ELSE 'scheduled' END
WHERE fulfillment_status NOT IN ('scheduled','preparing','ready_for_dispatch','out_for_delivery','delivered','delivery_failed');

-- Client-supplied payment statuses outside the vocab were never real payments.
UPDATE orders SET payment_status = 'failed'
WHERE payment_status NOT IN ('pending','paid','failed','refund_pending','refunded');

UPDATE orders SET order_status = CASE
  WHEN payment_status = 'pending' THEN 'pending_vendor'
  WHEN payment_status = 'failed' THEN 'cancelled'
  WHEN fulfillment_status = 'preparing' THEN 'preparing'
  WHEN fulfillment_status IN ('ready_for_dispatch','out_for_delivery','delivered') THEN 'ready'
  ELSE 'confirmed' END;

ALTER TABLE orders
  ALTER COLUMN subtotal_kobo SET NOT NULL,
  ALTER COLUMN delivery_fee_kobo SET NOT NULL,
  ALTER COLUMN service_fee_kobo SET NOT NULL,
  ALTER COLUMN total_kobo SET NOT NULL,
  ALTER COLUMN order_status SET NOT NULL,
  ALTER COLUMN order_status SET DEFAULT 'pending_vendor',
  ALTER COLUMN payment_status SET DEFAULT 'pending',
  ALTER COLUMN fulfillment_status SET DEFAULT 'scheduled',
  ALTER COLUMN delivery_address DROP NOT NULL;

ALTER TABLE orders RENAME COLUMN paystack_reference TO payment_reference;
CREATE UNIQUE INDEX orders_payment_reference_key ON orders (payment_reference);
CREATE UNIQUE INDEX orders_customer_idempotency_key ON orders (customer_id, idempotency_key);
CREATE INDEX orders_customer_id_idx ON orders (customer_id);
CREATE INDEX orders_vendor_id_idx ON orders (vendor_id);

ALTER TABLE orders
  ADD CONSTRAINT orders_payment_status_check CHECK (payment_status IN ('pending','paid','failed','refund_pending','refunded')),
  ADD CONSTRAINT orders_order_status_check CHECK (order_status IN ('pending_vendor','confirmed','preparing','ready','cancelled','timed_out')),
  ADD CONSTRAINT orders_fulfillment_status_check CHECK (fulfillment_status IN ('scheduled','preparing','ready_for_dispatch','out_for_delivery','delivered','delivery_failed')),
  ADD CONSTRAINT orders_fulfillment_mode_check CHECK (fulfillment_mode IN ('delivery','pickup')),
  ADD CONSTRAINT orders_ordering_mode_check CHECK (ordering_mode IN ('immediate','meal_drop')),
  ADD CONSTRAINT orders_meal_drop_id_check CHECK ((ordering_mode = 'meal_drop') = (meal_drop_id IS NOT NULL)),
  ADD CONSTRAINT orders_currency_check CHECK (currency = 'NGN'),
  ADD CONSTRAINT orders_amounts_nonnegative CHECK (
    subtotal_kobo >= 0 AND delivery_fee_kobo >= 0 AND service_fee_kobo >= 0 AND tip_kobo >= 0 AND total_kobo >= 0
  );
-- Rows created before server pricing used client totals; enforce the sum for new rows only.
ALTER TABLE orders ADD CONSTRAINT orders_total_sum CHECK (
  total_kobo = subtotal_kobo + delivery_fee_kobo + service_fee_kobo + tip_kobo
) NOT VALID;

/* ------------------------------ order_items ------------------------------ */

CREATE TABLE order_items (
  id VARCHAR(128) PRIMARY KEY DEFAULT gen_random_uuid()::TEXT,
  order_id VARCHAR(128) NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  offer_id TEXT,
  dish_id VARCHAR(128),
  name TEXT NOT NULL,
  image_url TEXT NOT NULL DEFAULT '',
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_kobo BIGINT NOT NULL CHECK (unit_kobo >= 0),
  line_kobo BIGINT NOT NULL CHECK (line_kobo >= 0),
  options JSONB NOT NULL DEFAULT '[]'::JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX order_items_order_id_idx ON order_items (order_id);

-- Move the old opaque JSON line items into rows (unitPrice was whole naira, as a number or Money).
INSERT INTO order_items (order_id, offer_id, dish_id, name, quantity, unit_kobo, line_kobo)
SELECT o.id,
       e->>'offerId',
       e->>'dishId',
       COALESCE(e->>'name', 'Item'),
       GREATEST(COALESCE((e->>'quantity')::INTEGER, 1), 1),
       unit.kobo,
       unit.kobo * GREATEST(COALESCE((e->>'quantity')::INTEGER, 1), 1)
FROM orders o
CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(o.items::JSONB) = 'array' THEN o.items::JSONB ELSE '[]'::JSONB END) AS e
CROSS JOIN LATERAL (
  SELECT GREATEST(ROUND(CASE jsonb_typeof(e->'unitPrice')
    WHEN 'number' THEN (e->>'unitPrice')::NUMERIC
    WHEN 'object' THEN COALESCE((e->'unitPrice'->>'amount')::NUMERIC, 0)
    ELSE 0 END * 100), 0)::BIGINT AS kobo
) AS unit;

ALTER TABLE orders
  DROP COLUMN items,
  DROP COLUMN total_ngn,
  DROP COLUMN subtotal_ngn,
  DROP COLUMN delivery_fee_ngn,
  DROP COLUMN packaging_fee_ngn;

/* --------------------------- append-only guard --------------------------- */

CREATE OR REPLACE FUNCTION reject_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
END;
$$;

/* ------------------------------ order_events ----------------------------- */

CREATE TABLE order_events (
  id VARCHAR(128) PRIMARY KEY DEFAULT gen_random_uuid()::TEXT,
  order_id VARCHAR(128) NOT NULL REFERENCES orders(id),
  type TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  actor_id VARCHAR(128),
  actor_role TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX order_events_order_id_idx ON order_events (order_id, created_at);
CREATE TRIGGER order_events_append_only BEFORE UPDATE OR DELETE ON order_events
  FOR EACH ROW EXECUTE FUNCTION reject_mutation();

/* -------------------------------- payments ------------------------------- */

CREATE TABLE payments (
  id VARCHAR(128) PRIMARY KEY DEFAULT gen_random_uuid()::TEXT,
  order_id VARCHAR(128) NOT NULL REFERENCES orders(id),
  provider TEXT NOT NULL CHECK (provider IN ('paystack','simulator')),
  reference TEXT NOT NULL UNIQUE,
  amount_kobo BIGINT NOT NULL CHECK (amount_kobo >= 0),
  currency CHAR(3) NOT NULL DEFAULT 'NGN' CHECK (currency = 'NGN'),
  status TEXT NOT NULL DEFAULT 'initializing' CHECK (status IN ('initializing','pending','succeeded','failed')),
  authorization_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX payments_order_id_idx ON payments (order_id);

CREATE TABLE payment_events (
  id VARCHAR(128) PRIMARY KEY DEFAULT gen_random_uuid()::TEXT,
  provider TEXT NOT NULL,
  provider_event_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  reference TEXT,
  amount_kobo BIGINT,
  currency CHAR(3),
  outcome TEXT NOT NULL DEFAULT 'received',
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (provider, provider_event_id)
);

/* -------------------------------- refunds -------------------------------- */

CREATE TABLE refunds (
  id VARCHAR(128) PRIMARY KEY DEFAULT gen_random_uuid()::TEXT,
  order_id VARCHAR(128) NOT NULL REFERENCES orders(id),
  amount_kobo BIGINT NOT NULL CHECK (amount_kobo > 0),
  currency CHAR(3) NOT NULL DEFAULT 'NGN' CHECK (currency = 'NGN'),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','processing','processed','failed')),
  reason TEXT NOT NULL,
  requested_by VARCHAR(128) NOT NULL,
  idempotency_key UUID NOT NULL UNIQUE,
  provider_refund_id TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX refunds_order_id_idx ON refunds (order_id);

/* ----------------------------- ledger_entries ---------------------------- */

CREATE TABLE ledger_entries (
  id VARCHAR(128) PRIMARY KEY DEFAULT gen_random_uuid()::TEXT,
  transaction_id VARCHAR(128) NOT NULL,
  order_id VARCHAR(128) REFERENCES orders(id),
  vendor_id VARCHAR(128) REFERENCES vendors(id),
  refund_id VARCHAR(128) REFERENCES refunds(id),
  account TEXT NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('debit','credit')),
  amount_kobo BIGINT NOT NULL CHECK (amount_kobo > 0),
  currency CHAR(3) NOT NULL CHECK (currency = 'NGN'),
  memo TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX ledger_entries_order_id_idx ON ledger_entries (order_id);
CREATE INDEX ledger_entries_vendor_account_idx ON ledger_entries (vendor_id, account);
CREATE TRIGGER ledger_entries_append_only BEFORE UPDATE OR DELETE ON ledger_entries
  FOR EACH ROW EXECUTE FUNCTION reject_mutation();

/* --------------------------------- outbox -------------------------------- */

CREATE TABLE outbox (
  id VARCHAR(128) PRIMARY KEY DEFAULT gen_random_uuid()::TEXT,
  kind TEXT NOT NULL,
  dedupe_key TEXT NOT NULL UNIQUE,
  payload JSONB NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','processing','done','failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  available_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  locked_at TIMESTAMPTZ,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX outbox_claim_idx ON outbox (status, available_at);
