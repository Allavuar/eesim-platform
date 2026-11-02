-- Ограничения целостности, которые drizzle-kit не создаёт сам
ALTER TABLE "users" ADD CONSTRAINT "users_email_lower_ck" CHECK ("email" = lower("email"));--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_failed_attempts_ck" CHECK ("failed_login_attempts" >= 0);--> statement-breakpoint
ALTER TABLE "grids" ADD CONSTRAINT "grids_version_ck" CHECK ("version" >= 1);--> statement-breakpoint
ALTER TABLE "grids" ADD CONSTRAINT "grids_title_ck" CHECK (length(btrim("title")) > 0);--> statement-breakpoint
ALTER TABLE "grids" ADD CONSTRAINT "grids_public_slug_ck" CHECK (NOT "is_public" OR "share_slug" IS NOT NULL);--> statement-breakpoint
ALTER TABLE "grids" ADD CONSTRAINT "grids_schema_object_ck" CHECK (jsonb_typeof("schema_data") = 'object');
