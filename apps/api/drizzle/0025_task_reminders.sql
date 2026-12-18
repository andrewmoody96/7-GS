ALTER TABLE "task_definitions" ADD COLUMN "remind_at" time;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "remind_tasks" boolean DEFAULT true NOT NULL;