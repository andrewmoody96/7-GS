ALTER TABLE "games" ADD COLUMN "reviewed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "lineup_entries" ADD COLUMN "checked_in_review" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "timezone_auto" boolean DEFAULT true NOT NULL;