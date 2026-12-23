CREATE TABLE menu_categories (
  id integer PRIMARY KEY AUTOINCREMENT,
  restaurant_id integer NOT NULL DEFAULT 1,
  name text NOT NULL,
  sort integer NOT NULL DEFAULT 0,
  created_at integer NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE INDEX menu_categories_restaurant_idx ON menu_categories (restaurant_id, sort);
