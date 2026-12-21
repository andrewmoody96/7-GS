ALTER TABLE "series" ADD COLUMN "kind" text DEFAULT 'regular' NOT NULL;--> statement-breakpoint
ALTER TABLE "series" ADD COLUMN "your_seed" integer;--> statement-breakpoint
ALTER TABLE "series" ADD COLUMN "opponent_playoff_seed" integer;--> statement-breakpoint
ALTER TABLE "series" ADD COLUMN "opponent_slot" integer;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "playoffs_from_season" integer;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "playoffs_from_series" integer;--> statement-breakpoint
ALTER TABLE "series" ADD CONSTRAINT "series_kind_ck" CHECK ("series"."kind" IN ('regular', 'playoff', 'exhibition', 'undecided'));