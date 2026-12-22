-- EG-4: vendor-managed catalog. Soft-archived dishes, undeclared allergens (NULL), storefront settings,
-- weekly operating hours (Africa/Lagos) and one delivery zone per (vendor, area).

ALTER TABLE dishes ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ;
-- NULL = the kitchen has not declared allergens; '[]' = declared none.
ALTER TABLE dishes ALTER COLUMN allergens DROP NOT NULL;
ALTER TABLE dishes ALTER COLUMN allergens DROP DEFAULT;
CREATE INDEX IF NOT EXISTS dishes_vendor_id_idx ON dishes (vendor_id);

ALTER TABLE meal_drops ADD CONSTRAINT meal_drops_status_check
  CHECK (status IN ('scheduled', 'open', 'locked', 'completed', 'cancelled')) NOT VALID;
CREATE INDEX IF NOT EXISTS meal_drops_vendor_id_idx ON meal_drops (vendor_id);
CREATE INDEX IF NOT EXISTS orders_meal_drop_id_idx ON orders (meal_drop_id) WHERE meal_drop_id IS NOT NULL;

ALTER TABLE vendors ADD COLUMN IF NOT EXISTS whatsapp_phone TEXT;
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS pickup_address TEXT;
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS pickup_window_note TEXT;
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS special_closure_note TEXT;
ALTER TABLE vendors ADD CONSTRAINT vendors_whatsapp_phone_e164_check
  CHECK (whatsapp_phone IS NULL OR whatsapp_phone ~ '^\+234[0-9]{10}$');

CREATE TABLE IF NOT EXISTS vendor_operating_hours (
  vendor_id VARCHAR(128) NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
  day SMALLINT NOT NULL CHECK (day BETWEEN 0 AND 6),
  open_time TEXT NOT NULL CHECK (open_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  close_time TEXT NOT NULL CHECK (close_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  closed BOOLEAN NOT NULL DEFAULT FALSE,
  PRIMARY KEY (vendor_id, day)
);

CREATE UNIQUE INDEX IF NOT EXISTS vendor_delivery_zones_vendor_area_key ON vendor_delivery_zones (vendor_id, area_id);
