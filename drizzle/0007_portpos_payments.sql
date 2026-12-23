ALTER TABLE settings ADD COLUMN platform_pin TEXT NOT NULL DEFAULT '9999';
--> statement-breakpoint
ALTER TABLE settings ADD COLUMN portpos_mode TEXT NOT NULL DEFAULT 'sandbox';
--> statement-breakpoint
ALTER TABLE settings ADD COLUMN portpos_merchant_key TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE settings ADD COLUMN portpos_app_key TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE settings ADD COLUMN portpos_card_fee_rate REAL NOT NULL DEFAULT 2.5;
--> statement-breakpoint
ALTER TABLE settings ADD COLUMN portpos_mfs_fee_rate REAL NOT NULL DEFAULT 2.2;
--> statement-breakpoint
ALTER TABLE settings ADD COLUMN portpos_fixed_fee INTEGER NOT NULL DEFAULT 1;
--> statement-breakpoint
CREATE TABLE restaurants (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL,
  tagline TEXT NOT NULL DEFAULT '',
  owner_name TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  area TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  facebook_url TEXT NOT NULL DEFAULT '',
  opening_hours TEXT NOT NULL DEFAULT '',
  logo_blob_key TEXT NOT NULL DEFAULT '',
  base_color TEXT NOT NULL DEFAULT '#1b3a2a',
  table_count INTEGER NOT NULL DEFAULT 10,
  order_base_url TEXT NOT NULL DEFAULT '',
  vat_rate REAL NOT NULL DEFAULT 5,
  service_rate REAL NOT NULL DEFAULT 0,
  manager_pin TEXT NOT NULL DEFAULT '1234',
  chef_pin TEXT NOT NULL DEFAULT '2222',
  pin_fail_count INTEGER NOT NULL DEFAULT 0,
  pin_locked_until INTEGER NOT NULL DEFAULT 0,
  plan TEXT NOT NULL DEFAULT 'starter',
  status TEXT NOT NULL DEFAULT 'trial',
  trial_ends_at INTEGER NOT NULL,
  subscription_ends_at INTEGER NOT NULL,
  portpos_mode TEXT NOT NULL DEFAULT 'sandbox',
  portpos_merchant_key TEXT NOT NULL DEFAULT '',
  portpos_app_key TEXT NOT NULL DEFAULT '',
  portpos_card_fee_rate REAL NOT NULL DEFAULT 2.5,
  portpos_mfs_fee_rate REAL NOT NULL DEFAULT 2.2,
  portpos_fixed_fee INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE subscription_payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  restaurant_id INTEGER NOT NULL,
  amount INTEGER NOT NULL,
  method TEXT NOT NULL DEFAULT 'bKash',
  months INTEGER NOT NULL DEFAULT 1,
  note TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
ALTER TABLE menu_items ADD COLUMN restaurant_id INTEGER NOT NULL DEFAULT 1;
--> statement-breakpoint
ALTER TABLE orders ADD COLUMN restaurant_id INTEGER NOT NULL DEFAULT 1;
--> statement-breakpoint
ALTER TABLE waiter_calls ADD COLUMN restaurant_id INTEGER NOT NULL DEFAULT 1;
--> statement-breakpoint
ALTER TABLE bills ADD COLUMN restaurant_id INTEGER NOT NULL DEFAULT 1;
--> statement-breakpoint
ALTER TABLE bills ADD COLUMN provider TEXT NOT NULL DEFAULT 'manual';
--> statement-breakpoint
ALTER TABLE bills ADD COLUMN provider_txn_id TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE bills ADD COLUMN fee_amount INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE bills ADD COLUMN net_amount INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
UPDATE bills SET net_amount = total WHERE net_amount = 0;
--> statement-breakpoint
ALTER TABLE game_scores ADD COLUMN restaurant_id INTEGER NOT NULL DEFAULT 1;
--> statement-breakpoint
ALTER TABLE game_rewards ADD COLUMN restaurant_id INTEGER NOT NULL DEFAULT 1;
--> statement-breakpoint
CREATE TABLE payment_attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  restaurant_id INTEGER NOT NULL DEFAULT 1,
  table_no INTEGER NOT NULL,
  invoice_no TEXT NOT NULL,
  amount INTEGER NOT NULL,
  provider TEXT NOT NULL DEFAULT 'portpos',
  status TEXT NOT NULL DEFAULT 'pending',
  provider_txn_id TEXT NOT NULL DEFAULT '',
  method TEXT NOT NULL DEFAULT '',
  fee_amount INTEGER NOT NULL DEFAULT 0,
  net_amount INTEGER NOT NULL DEFAULT 0,
  bill_id INTEGER,
  mode TEXT NOT NULL DEFAULT 'sandbox',
  session_token_hash TEXT NOT NULL DEFAULT '',
  failure_reason TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE restaurant_tables_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  restaurant_id INTEGER NOT NULL DEFAULT 1,
  table_no INTEGER NOT NULL DEFAULT 1,
  label TEXT NOT NULL
);
--> statement-breakpoint
INSERT INTO restaurant_tables_new (restaurant_id, table_no, label)
  SELECT 1, id, label FROM restaurant_tables;
--> statement-breakpoint
DROP TABLE restaurant_tables;
--> statement-breakpoint
ALTER TABLE restaurant_tables_new RENAME TO restaurant_tables;
--> statement-breakpoint
ALTER TABLE orders ADD COLUMN order_code TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE bills ADD COLUMN order_codes_json TEXT NOT NULL DEFAULT '[]';
--> statement-breakpoint
ALTER TABLE restaurants ADD COLUMN parcel_fee INTEGER NOT NULL DEFAULT 20;
--> statement-breakpoint
ALTER TABLE orders ADD COLUMN order_type TEXT NOT NULL DEFAULT 'dine_in';
--> statement-breakpoint
ALTER TABLE orders ADD COLUMN customer_name TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE orders ADD COLUMN customer_phone TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE orders ADD COLUMN pickup_at INTEGER;
--> statement-breakpoint
ALTER TABLE orders ADD COLUMN parcel_fee INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE payment_attempts ADD COLUMN customer_phone TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE restaurants ADD COLUMN hours_json TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE restaurants ADD COLUMN special_closed_json TEXT NOT NULL DEFAULT '[]';
--> statement-breakpoint
ALTER TABLE restaurants ADD COLUMN allow_preorder INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE restaurants ADD COLUMN booking_blocked_json TEXT NOT NULL DEFAULT '[]';
