ALTER TABLE orders ADD COLUMN order_date TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE orders ADD COLUMN order_time TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE orders ADD COLUMN daily_serial INTEGER NOT NULL DEFAULT 0;
