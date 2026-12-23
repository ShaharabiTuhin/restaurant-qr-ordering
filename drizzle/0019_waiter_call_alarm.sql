ALTER TABLE waiter_calls ADD COLUMN reason TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE waiter_calls ADD COLUMN note TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE waiter_calls ADD COLUMN call_count INTEGER NOT NULL DEFAULT 1;
--> statement-breakpoint
ALTER TABLE waiter_calls ADD COLUMN last_call_at INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE waiter_calls ADD COLUMN acknowledged_at INTEGER;
--> statement-breakpoint
ALTER TABLE waiter_calls ADD COLUMN resolved_at INTEGER;
