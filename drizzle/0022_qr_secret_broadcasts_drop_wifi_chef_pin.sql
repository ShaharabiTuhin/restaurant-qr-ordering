ALTER TABLE restaurants ADD COLUMN qr_secret TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS broadcasts (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, body TEXT NOT NULL, created_at INTEGER NOT NULL);
--> statement-breakpoint
ALTER TABLE restaurants DROP COLUMN chef_pin;
--> statement-breakpoint
ALTER TABLE settings DROP COLUMN chef_pin;
