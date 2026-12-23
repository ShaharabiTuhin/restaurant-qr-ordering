CREATE TABLE IF NOT EXISTS suggestions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  restaurant_id INTEGER NOT NULL DEFAULT 0,
  category TEXT NOT NULL DEFAULT 'restaurant',
  rating INTEGER NOT NULL DEFAULT 0,
  message TEXT NOT NULL,
  contact TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'new',
  created_at INTEGER NOT NULL,
  resolved_at INTEGER
);
