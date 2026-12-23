ALTER TABLE settings ADD COLUMN pin_fail_count INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE settings ADD COLUMN pin_locked_until INTEGER NOT NULL DEFAULT 0;
