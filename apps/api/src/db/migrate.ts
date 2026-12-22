import { sql } from "drizzle-orm";
import { getDb } from "./index";

export async function runMigrations() {
  const db = getDb();

  const ddlStatements = [
    `CREATE TABLE IF NOT EXISTS users (
      id VARCHAR(128) PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      phone TEXT,
      role TEXT NOT NULL DEFAULT 'customer',
      status TEXT NOT NULL DEFAULT 'active',
      joined_at TIMESTAMP NOT NULL DEFAULT NOW()
    );`,

    `CREATE TABLE IF NOT EXISTS vendors (
      id VARCHAR(128) PRIMARY KEY,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      handle TEXT NOT NULL,
      description TEXT NOT NULL,
      public_area TEXT NOT NULL,
      state TEXT NOT NULL DEFAULT 'Lagos',
      category TEXT NOT NULL,
      verified BOOLEAN NOT NULL DEFAULT TRUE,
      rating TEXT NOT NULL DEFAULT '4.8',
      review_count INTEGER NOT NULL DEFAULT 0,
      avatar_url TEXT NOT NULL,
      cover_url TEXT NOT NULL,
      accepts_orders BOOLEAN NOT NULL DEFAULT TRUE,
      fulfillment_modes TEXT NOT NULL DEFAULT '["delivery","pickup"]',
      status TEXT NOT NULL DEFAULT 'approved',
      cac_number TEXT,
      bank_name TEXT,
      account_number TEXT,
      account_name TEXT,
      kitchen_address TEXT,
      created_at TIMESTAMP NOT NULL DEFAULT NOW()
    );`,

    `CREATE TABLE IF NOT EXISTS vendor_delivery_zones (
      id VARCHAR(128) PRIMARY KEY,
      vendor_id VARCHAR(128) NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
      area_id VARCHAR(128) NOT NULL,
      name TEXT NOT NULL,
      state TEXT NOT NULL DEFAULT 'Lagos',
      enabled BOOLEAN NOT NULL DEFAULT TRUE,
      delivery_fee_ngn INTEGER NOT NULL DEFAULT 800,
      estimate TEXT NOT NULL DEFAULT '35–50 min',
      minimum_order_ngn INTEGER NOT NULL DEFAULT 0,
      immediate_enabled BOOLEAN NOT NULL DEFAULT TRUE,
      scheduled_enabled BOOLEAN NOT NULL DEFAULT TRUE
    );`,

    `CREATE TABLE IF NOT EXISTS dishes (
      id VARCHAR(128) PRIMARY KEY,
      vendor_id VARCHAR(128) NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      slug TEXT NOT NULL,
      description TEXT NOT NULL,
      category TEXT NOT NULL,
      price_ngn INTEGER NOT NULL,
      image_url TEXT NOT NULL,
      image_urls TEXT NOT NULL DEFAULT '[]',
      allergens TEXT NOT NULL DEFAULT '[]',
      option_groups TEXT NOT NULL DEFAULT '[]',
      is_available BOOLEAN NOT NULL DEFAULT TRUE,
      daily_limit INTEGER NOT NULL DEFAULT 100,
      remaining_today INTEGER NOT NULL DEFAULT 100,
      preparation_estimate TEXT NOT NULL DEFAULT '25–35 min',
      archived BOOLEAN NOT NULL DEFAULT FALSE,
      inventory_date TEXT NOT NULL DEFAULT '',
      vendor_created BOOLEAN NOT NULL DEFAULT FALSE
    );`,

    `CREATE TABLE IF NOT EXISTS meal_drops (
      id VARCHAR(128) PRIMARY KEY,
      vendor_id VARCHAR(128) NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
      dish_id VARCHAR(128) NOT NULL REFERENCES dishes(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      batch_date TEXT NOT NULL,
      cutoff_time TEXT NOT NULL,
      portions_max INTEGER NOT NULL,
      portions_reserved INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'open'
    );`,

    `CREATE TABLE IF NOT EXISTS orders (
      id VARCHAR(128) PRIMARY KEY,
      reference TEXT NOT NULL UNIQUE,
      customer_id VARCHAR(128) NOT NULL REFERENCES users(id),
      vendor_id VARCHAR(128) NOT NULL REFERENCES vendors(id),
      vendor_name TEXT NOT NULL,
      total_ngn INTEGER NOT NULL,
      subtotal_ngn INTEGER NOT NULL,
      delivery_fee_ngn INTEGER NOT NULL DEFAULT 0,
      packaging_fee_ngn INTEGER NOT NULL DEFAULT 300,
      fulfillment_mode TEXT NOT NULL,
      fulfillment_status TEXT NOT NULL DEFAULT 'received',
      payment_status TEXT NOT NULL DEFAULT 'paid',
      delivery_address TEXT NOT NULL,
      customer_name TEXT NOT NULL,
      customer_phone TEXT,
      paystack_reference TEXT,
      items TEXT NOT NULL DEFAULT '[]',
      created_at TIMESTAMP NOT NULL DEFAULT NOW()
    );`,

    `CREATE TABLE IF NOT EXISTS coverage_hubs (
      area_id VARCHAR(128) PRIMARY KEY,
      name TEXT NOT NULL,
      state TEXT NOT NULL,
      enabled BOOLEAN NOT NULL DEFAULT TRUE,
      active_vendors INTEGER NOT NULL DEFAULT 1,
      customer_demand TEXT NOT NULL DEFAULT 'high',
      is_auto_discovered BOOLEAN NOT NULL DEFAULT FALSE
    );`,

    `CREATE TABLE IF NOT EXISTS audit_logs (
      id VARCHAR(128) PRIMARY KEY,
      admin_name TEXT NOT NULL,
      action TEXT NOT NULL,
      target TEXT NOT NULL,
      category TEXT NOT NULL,
      timestamp TIMESTAMP NOT NULL DEFAULT NOW()
    );`,
  ];

  for (const statement of ddlStatements) {
    await db.execute(sql.raw(statement));
  }
  await db.execute(sql.raw("ALTER TABLE users ADD COLUMN IF NOT EXISTS password_hash TEXT"));
  await db.execute(sql.raw("ALTER TABLE vendors ADD COLUMN IF NOT EXISTS pickup_settings_json TEXT"));
  await db.execute(sql.raw("ALTER TABLE vendors ADD COLUMN IF NOT EXISTS operating_schedule_json TEXT"));
  await db.execute(sql.raw("ALTER TABLE dishes ADD COLUMN IF NOT EXISTS image_urls TEXT NOT NULL DEFAULT '[]'"));
  await db.execute(sql.raw("ALTER TABLE dishes ADD COLUMN IF NOT EXISTS daily_limit INTEGER NOT NULL DEFAULT 100"));
  await db.execute(sql.raw("ALTER TABLE dishes ADD COLUMN IF NOT EXISTS remaining_today INTEGER NOT NULL DEFAULT 100"));
  await db.execute(sql.raw("ALTER TABLE dishes ADD COLUMN IF NOT EXISTS preparation_estimate TEXT NOT NULL DEFAULT '25–35 min'"));
  await db.execute(sql.raw("ALTER TABLE dishes ADD COLUMN IF NOT EXISTS archived BOOLEAN NOT NULL DEFAULT FALSE"));
  await db.execute(sql.raw("ALTER TABLE dishes ADD COLUMN IF NOT EXISTS inventory_date TEXT NOT NULL DEFAULT ''"));
  await db.execute(sql.raw("ALTER TABLE dishes ADD COLUMN IF NOT EXISTS vendor_created BOOLEAN NOT NULL DEFAULT FALSE"));
  await db.execute(sql.raw("ALTER TABLE meal_drops ADD COLUMN IF NOT EXISTS description TEXT NOT NULL DEFAULT ''"));
  await db.execute(sql.raw("ALTER TABLE meal_drops ADD COLUMN IF NOT EXISTS image_url TEXT NOT NULL DEFAULT '/assets/hero-jollof.png'"));
  await db.execute(sql.raw("ALTER TABLE meal_drops ADD COLUMN IF NOT EXISTS fulfillment_start TEXT NOT NULL DEFAULT '13:00'"));
  await db.execute(sql.raw("ALTER TABLE meal_drops ADD COLUMN IF NOT EXISTS fulfillment_end TEXT NOT NULL DEFAULT '16:00'"));
  await db.execute(sql.raw("ALTER TABLE meal_drops ADD COLUMN IF NOT EXISTS items_json TEXT NOT NULL DEFAULT '[]'"));
  await db.execute(sql.raw("ALTER TABLE orders ADD COLUMN IF NOT EXISTS client_request_id VARCHAR(36)"));
  await db.execute(sql.raw("ALTER TABLE orders ADD COLUMN IF NOT EXISTS request_hash TEXT"));
  await db.execute(sql.raw("CREATE UNIQUE INDEX IF NOT EXISTS orders_client_request_id_idx ON orders(client_request_id)"));
  await db.execute(sql.raw("CREATE TABLE IF NOT EXISTS sessions (token_hash VARCHAR(64) PRIMARY KEY, user_id VARCHAR(128) NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at TIMESTAMP NOT NULL)"));
  await db.execute(sql.raw("CREATE TABLE IF NOT EXISTS posts (id VARCHAR(128) PRIMARY KEY, vendor_id VARCHAR(128) NOT NULL REFERENCES vendors(id) ON DELETE CASCADE, caption TEXT NOT NULL, media_json TEXT NOT NULL, linked_offer_id TEXT, status TEXT NOT NULL CHECK (status IN ('draft','scheduled','published','hidden')), scheduled_at TIMESTAMP, published_at TIMESTAMP, created_at TIMESTAMP NOT NULL DEFAULT NOW())"));
  await db.execute(sql.raw("CREATE INDEX IF NOT EXISTS posts_feed_idx ON posts (published_at DESC, id DESC)"));
  await db.execute(sql.raw("CREATE TABLE IF NOT EXISTS vendor_follows (user_id VARCHAR(128) NOT NULL REFERENCES users(id) ON DELETE CASCADE, vendor_id VARCHAR(128) NOT NULL REFERENCES vendors(id) ON DELETE CASCADE, created_at TIMESTAMP NOT NULL DEFAULT NOW(), PRIMARY KEY (user_id, vendor_id))"));
  await db.execute(sql.raw("CREATE INDEX IF NOT EXISTS vendor_follows_vendor_idx ON vendor_follows (vendor_id)"));
  await db.execute(sql.raw("CREATE TABLE IF NOT EXISTS saved_posts (user_id VARCHAR(128) NOT NULL REFERENCES users(id) ON DELETE CASCADE, post_id VARCHAR(128) NOT NULL REFERENCES posts(id) ON DELETE CASCADE, created_at TIMESTAMP NOT NULL DEFAULT NOW(), PRIMARY KEY (user_id, post_id))"));
  await db.execute(sql.raw("CREATE TABLE IF NOT EXISTS post_likes (user_id VARCHAR(128) NOT NULL REFERENCES users(id) ON DELETE CASCADE, post_id VARCHAR(128) NOT NULL REFERENCES posts(id) ON DELETE CASCADE, PRIMARY KEY (user_id, post_id))"));
  await db.execute(sql.raw("CREATE TABLE IF NOT EXISTS post_comments (id VARCHAR(128) PRIMARY KEY, post_id VARCHAR(128) NOT NULL REFERENCES posts(id) ON DELETE CASCADE, user_id VARCHAR(128) NOT NULL REFERENCES users(id) ON DELETE CASCADE, body VARCHAR(280) NOT NULL, created_at TIMESTAMP NOT NULL DEFAULT NOW())"));
  await db.execute(sql.raw("CREATE INDEX IF NOT EXISTS post_comments_post_created_idx ON post_comments(post_id, created_at DESC)"));
  await db.execute(sql.raw("CREATE TABLE IF NOT EXISTS comment_reactions (user_id VARCHAR(128) NOT NULL REFERENCES users(id) ON DELETE CASCADE, comment_id VARCHAR(128) NOT NULL REFERENCES post_comments(id) ON DELETE CASCADE, reaction TEXT NOT NULL CHECK (reaction IN ('like', 'love')), PRIMARY KEY (user_id, comment_id))"));
  await db.execute(sql.raw("CREATE INDEX IF NOT EXISTS saved_posts_post_idx ON saved_posts (post_id)"));
  await db.execute(sql.raw("CREATE TABLE IF NOT EXISTS weekly_plans (id VARCHAR(128) PRIMARY KEY, vendor_id VARCHAR(128) NOT NULL REFERENCES vendors(id) ON DELETE CASCADE, name TEXT NOT NULL, description TEXT NOT NULL, image_url TEXT NOT NULL, weekly_price_ngn INTEGER NOT NULL, capacity INTEGER NOT NULL, enrollment_cutoff_hours INTEGER NOT NULL, days_json TEXT NOT NULL, fulfillment_modes_json TEXT NOT NULL, status TEXT NOT NULL CHECK (status IN ('draft','published','paused')), created_at TIMESTAMP NOT NULL DEFAULT NOW())"));
  await db.execute(sql.raw("CREATE INDEX IF NOT EXISTS weekly_plans_vendor_idx ON weekly_plans(vendor_id)"));
  await db.execute(sql.raw("CREATE TABLE IF NOT EXISTS weekly_plan_requests (id VARCHAR(128) PRIMARY KEY, plan_id VARCHAR(128) NOT NULL REFERENCES weekly_plans(id) ON DELETE CASCADE, vendor_id VARCHAR(128) NOT NULL REFERENCES vendors(id) ON DELETE CASCADE, customer_id VARCHAR(128) NOT NULL REFERENCES users(id) ON DELETE CASCADE, start_week VARCHAR(10) NOT NULL, status TEXT NOT NULL CHECK (status IN ('pending_payment','cancelled')), fulfillment_mode TEXT NOT NULL CHECK (fulfillment_mode IN ('delivery','pickup')), area_id VARCHAR(128), delivery_address TEXT, weekly_price_ngn INTEGER NOT NULL, plan_snapshot_json TEXT NOT NULL, created_at TIMESTAMP NOT NULL DEFAULT NOW())"));
  await db.execute(sql.raw("CREATE UNIQUE INDEX IF NOT EXISTS weekly_plan_requests_identity_idx ON weekly_plan_requests(customer_id, plan_id, start_week)"));
}
