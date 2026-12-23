CREATE TABLE IF NOT EXISTS sync_receipts (
  client_uuid TEXT PRIMARY KEY,
  action TEXT NOT NULL,
  restaurant_id INTEGER NOT NULL DEFAULT 0,
  client_ts INTEGER NOT NULL DEFAULT 0,
  result_json TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL
);
