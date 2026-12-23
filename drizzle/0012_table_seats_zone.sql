ALTER TABLE restaurant_tables ADD COLUMN seats INTEGER NOT NULL DEFAULT 4;
--> statement-breakpoint
ALTER TABLE restaurant_tables ADD COLUMN zone TEXT NOT NULL DEFAULT '';
