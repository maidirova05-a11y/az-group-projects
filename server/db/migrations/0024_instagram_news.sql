-- Новости из Instagram: номер публикации (чтобы не создавать повторно) и хранилище обновляемого токена.
ALTER TABLE "news" ADD COLUMN "instagram_id" text;--> statement-breakpoint
CREATE UNIQUE INDEX "news_instagram_uq" ON "news" USING btree ("instagram_id");--> statement-breakpoint
CREATE TABLE "instagram_state" (
	"key" text PRIMARY KEY NOT NULL,
	"value" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
