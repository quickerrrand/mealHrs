-- M-4 / C-3 / C-7 / M-19: catalog money in integer kobo, server-side Meal Drop cutoff and capacity,
-- restricted-goods flag on dishes.

-- Dishes: price_ngn (whole naira) -> price_kobo (bigint).
ALTER TABLE dishes ADD COLUMN price_kobo BIGINT;
UPDATE dishes SET price_kobo = price_ngn::BIGINT * 100;
ALTER TABLE dishes ALTER COLUMN price_kobo SET NOT NULL;
ALTER TABLE dishes ADD CONSTRAINT dishes_price_kobo_nonnegative CHECK (price_kobo >= 0);
ALTER TABLE dishes DROP COLUMN price_ngn;

-- Restricted goods (alcohol, tobacco, ...) are blocked at quote time while FEATURE_RESTRICTED_GOODS is off.
ALTER TABLE dishes ADD COLUMN restricted BOOLEAN NOT NULL DEFAULT FALSE;
UPDATE dishes SET restricted = TRUE
  WHERE category ~* '(alcohol|wine|beer|spirit|liquor|cocktail|tobacco|cigar|shisha)';

-- Meal Drops: enforceable cutoff + capacity. cutoff_time stays as the display label.
ALTER TABLE meal_drops ADD COLUMN cutoff_at TIMESTAMPTZ;
-- Only ISO-looking labels can be converted; free-text labels stay NULL, which checkout treats as closed.
UPDATE meal_drops SET cutoff_at = cutoff_time::TIMESTAMPTZ
  WHERE cutoff_time ~ '^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?)?([+-]\d{2}(:?\d{2})?|Z)?$';
ALTER TABLE meal_drops ADD COLUMN max_per_order INTEGER NOT NULL DEFAULT 4;
ALTER TABLE meal_drops ADD CONSTRAINT meal_drops_capacity CHECK (
  portions_max >= 0 AND portions_reserved >= 0 AND portions_reserved <= portions_max AND max_per_order > 0
);
