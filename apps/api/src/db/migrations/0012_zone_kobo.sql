-- EG-2: delivery-zone money in integer kobo (whole naira x 100), like dishes (0010) and orders (0011).
ALTER TABLE vendor_delivery_zones ADD COLUMN delivery_fee_kobo BIGINT;
ALTER TABLE vendor_delivery_zones ADD COLUMN minimum_order_kobo BIGINT;
UPDATE vendor_delivery_zones SET
  delivery_fee_kobo = delivery_fee_ngn::BIGINT * 100,
  minimum_order_kobo = minimum_order_ngn::BIGINT * 100;
ALTER TABLE vendor_delivery_zones
  ALTER COLUMN delivery_fee_kobo SET NOT NULL,
  ALTER COLUMN delivery_fee_kobo SET DEFAULT 80000,
  ALTER COLUMN minimum_order_kobo SET NOT NULL,
  ALTER COLUMN minimum_order_kobo SET DEFAULT 0,
  ADD CONSTRAINT vendor_delivery_zones_money_nonnegative CHECK (delivery_fee_kobo >= 0 AND minimum_order_kobo >= 0),
  DROP COLUMN delivery_fee_ngn,
  DROP COLUMN minimum_order_ngn;
