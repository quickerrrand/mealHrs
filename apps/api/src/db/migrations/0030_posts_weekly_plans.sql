-- Stored vendor posts with likes, comments and comment reactions (replaces the synthesised
-- "post-<vendorId>" feed cards), admin post moderation (EG-6), and weekly meal plans with
-- non-paying customer requests.

CREATE TABLE IF NOT EXISTS posts (
  id VARCHAR(160) PRIMARY KEY,
  vendor_id VARCHAR(128) NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
  caption TEXT NOT NULL CHECK (char_length(caption) <= 2200),
  media JSONB NOT NULL,
  linked_offer_id VARCHAR(160),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'scheduled', 'published', 'hidden')),
  scheduled_at TIMESTAMPTZ,
  published_at TIMESTAMPTZ,
  -- Admin moderation, separate from the vendor's own 'hidden' status.
  hidden_at TIMESTAMPTZ,
  hidden_reason TEXT,
  hidden_by VARCHAR(128),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (status <> 'scheduled' OR scheduled_at IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS posts_vendor_id_idx ON posts (vendor_id, created_at DESC);
CREATE INDEX IF NOT EXISTS posts_public_idx ON posts (published_at DESC) WHERE hidden_at IS NULL;

-- Keep existing saves working: each approved kitchen's synthesised card becomes a stored post with the same id.
INSERT INTO posts (id, vendor_id, caption, media, linked_offer_id, status, published_at, created_at)
SELECT
  'post-' || v.id,
  v.id,
  v.description,
  jsonb_build_object(
    'kind', 'image',
    'src', COALESCE(NULLIF(d.image_url, ''), NULLIF(v.cover_url, ''), '/assets/hero-jollof.png'),
    'width', 1080,
    'height', 1920,
    'alt', v.name || ' featured dish'
  ),
  CASE WHEN d.id IS NULL THEN NULL ELSE 'offer-' || d.id END,
  'published',
  v.created_at,
  v.created_at
FROM vendors v
LEFT JOIN LATERAL (
  SELECT id, image_url FROM dishes WHERE vendor_id = v.id AND archived_at IS NULL ORDER BY id LIMIT 1
) d ON TRUE
WHERE v.status = 'approved'
ON CONFLICT (id) DO NOTHING;

DELETE FROM saved_posts WHERE post_id NOT IN (SELECT id FROM posts);
ALTER TABLE saved_posts
  ADD CONSTRAINT saved_posts_post_id_fkey FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE;

CREATE TABLE IF NOT EXISTS post_likes (
  user_id VARCHAR(128) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  post_id VARCHAR(160) NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, post_id)
);
CREATE INDEX IF NOT EXISTS post_likes_post_id_idx ON post_likes (post_id);

CREATE TABLE IF NOT EXISTS post_comments (
  id VARCHAR(128) PRIMARY KEY,
  post_id VARCHAR(160) NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id VARCHAR(128) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 280),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS post_comments_post_id_idx ON post_comments (post_id, created_at DESC);

CREATE TABLE IF NOT EXISTS comment_reactions (
  user_id VARCHAR(128) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  comment_id VARCHAR(128) NOT NULL REFERENCES post_comments(id) ON DELETE CASCADE,
  reaction TEXT NOT NULL CHECK (reaction IN ('like', 'love')),
  PRIMARY KEY (user_id, comment_id)
);
CREATE INDEX IF NOT EXISTS comment_reactions_comment_id_idx ON comment_reactions (comment_id);

CREATE TABLE IF NOT EXISTS weekly_plans (
  id VARCHAR(128) PRIMARY KEY,
  vendor_id VARCHAR(128) NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  image_url TEXT NOT NULL,
  weekly_price_kobo BIGINT NOT NULL CHECK (weekly_price_kobo > 0),
  currency TEXT NOT NULL DEFAULT 'NGN' CHECK (currency = 'NGN'),
  capacity INTEGER NOT NULL CHECK (capacity > 0),
  enrollment_cutoff_hours INTEGER NOT NULL CHECK (enrollment_cutoff_hours BETWEEN 1 AND 168),
  days JSONB NOT NULL,
  fulfillment_modes JSONB NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'paused')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS weekly_plans_vendor_id_idx ON weekly_plans (vendor_id);

-- A request is not a subscription or an order: no payment, no reserved capacity, no fulfilment.
CREATE TABLE IF NOT EXISTS weekly_plan_requests (
  id VARCHAR(128) PRIMARY KEY,
  plan_id VARCHAR(128) NOT NULL REFERENCES weekly_plans(id) ON DELETE CASCADE,
  vendor_id VARCHAR(128) NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
  customer_id VARCHAR(128) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  start_week VARCHAR(10) NOT NULL CHECK (start_week ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
  status TEXT NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'accepted', 'declined', 'cancelled')),
  fulfillment_mode TEXT NOT NULL CHECK (fulfillment_mode IN ('delivery', 'pickup')),
  area_id VARCHAR(128),
  delivery_address TEXT,
  weekly_price_kobo BIGINT NOT NULL CHECK (weekly_price_kobo > 0),
  currency TEXT NOT NULL DEFAULT 'NGN' CHECK (currency = 'NGN'),
  plan_snapshot JSONB NOT NULL,
  decided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (customer_id, plan_id, start_week),
  CHECK ((fulfillment_mode = 'delivery') = (area_id IS NOT NULL AND delivery_address IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS weekly_plan_requests_vendor_id_idx ON weekly_plan_requests (vendor_id, created_at DESC);
CREATE INDEX IF NOT EXISTS weekly_plan_requests_plan_week_idx ON weekly_plan_requests (plan_id, start_week, status);
