DROP TABLE IF EXISTS entry_details;
--> statement-breakpoint
DROP TABLE IF EXISTS entries;
--> statement-breakpoint
CREATE TABLE settings (
  id INTEGER PRIMARY KEY,
  restaurant_name TEXT NOT NULL,
  location TEXT NOT NULL,
  base_color TEXT NOT NULL,
  manager_pin TEXT NOT NULL,
  chef_pin TEXT NOT NULL,
  order_base_url TEXT NOT NULL DEFAULT '',
  vat_rate REAL NOT NULL DEFAULT 5,
  service_rate REAL NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE TABLE menu_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  price INTEGER NOT NULL,
  rating REAL NOT NULL DEFAULT 4.5,
  prep_minutes INTEGER NOT NULL DEFAULT 15,
  available INTEGER NOT NULL DEFAULT 1,
  sort INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE TABLE orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  table_no INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'placed',
  note TEXT NOT NULL DEFAULT '',
  total INTEGER NOT NULL,
  payment_method TEXT NOT NULL DEFAULT '',
  bill_id INTEGER,
  bill_requested INTEGER NOT NULL DEFAULT 0,
  paid INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE order_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  price INTEGER NOT NULL,
  qty INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE waiter_calls (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  table_no INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'waiting',
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE bills (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  invoice_no TEXT NOT NULL DEFAULT '',
  table_no INTEGER NOT NULL,
  items_json TEXT NOT NULL DEFAULT '[]',
  subtotal INTEGER NOT NULL,
  vat_rate REAL NOT NULL,
  vat_amount INTEGER NOT NULL,
  service_rate REAL NOT NULL,
  service_amount INTEGER NOT NULL,
  discount_pct REAL NOT NULL DEFAULT 0,
  discount_amount INTEGER NOT NULL DEFAULT 0,
  total INTEGER NOT NULL,
  method TEXT NOT NULL,
  tendered INTEGER NOT NULL DEFAULT 0,
  change_amount INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
