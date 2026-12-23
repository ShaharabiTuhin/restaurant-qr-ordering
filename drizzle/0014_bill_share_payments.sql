CREATE TABLE IF NOT EXISTS share_payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  restaurant_id INTEGER NOT NULL DEFAULT 1,
  table_no INTEGER NOT NULL DEFAULT 0,
  payer_name TEXT NOT NULL DEFAULT '',
  amount INTEGER NOT NULL,
  tip_amount INTEGER NOT NULL DEFAULT 0,
  charity_amount INTEGER NOT NULL DEFAULT 0,
  method TEXT NOT NULL DEFAULT 'Cash',
  provider TEXT NOT NULL DEFAULT 'manual',
  provider_txn_id TEXT NOT NULL DEFAULT '',
  bill_id INTEGER,
  created_at INTEGER NOT NULL
);
