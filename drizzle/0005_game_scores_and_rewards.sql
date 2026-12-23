CREATE TABLE game_scores (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  table_no INTEGER NOT NULL,
  player_name TEXT NOT NULL,
  game TEXT NOT NULL,
  score INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE game_rewards (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  table_no INTEGER NOT NULL,
  note TEXT NOT NULL DEFAULT 'Free dessert',
  honoured INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
