ALTER TABLE restaurants ADD COLUMN floor_mode TEXT NOT NULL DEFAULT 'simple';
--> statement-breakpoint
ALTER TABLE restaurants ADD COLUMN floors_json TEXT NOT NULL DEFAULT '[]';
--> statement-breakpoint
ALTER TABLE restaurants ADD COLUMN table_alias_json TEXT NOT NULL DEFAULT '{}';
--> statement-breakpoint
ALTER TABLE restaurant_tables ADD COLUMN floor_no INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE restaurant_tables ADD COLUMN floor_label TEXT NOT NULL DEFAULT '';
