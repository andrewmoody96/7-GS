ALTER TYPE "public"."result_detail" ADD VALUE 'off';--> statement-breakpoint
ALTER TABLE "games" DROP CONSTRAINT "games_detail_ck";--> statement-breakpoint
ALTER TABLE "series" ADD COLUMN "off_day" integer;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "off_day" integer;--> statement-breakpoint
ALTER TABLE "games" ADD CONSTRAINT "games_detail_ck" CHECK (("games"."result" IS NULL) = ("games"."result_detail" IS NULL OR "games"."result_detail"::text IN ('suspended', 'off')));--> statement-breakpoint
ALTER TABLE "series" ADD CONSTRAINT "series_off_day_ck" CHECK ("series"."off_day" IS NULL OR ("series"."off_day" BETWEEN 1 AND 7 AND "series"."number" >= 1));