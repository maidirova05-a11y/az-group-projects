-- Копия заявки в Bitrix24: состояние отправки и повторов (server/lib/bitrix.ts). Только новые колонки, старые заявки не трогаются (bitrix_status = null).
ALTER TABLE "leads" ADD COLUMN "bitrix_status" text;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "bitrix_attempts" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "bitrix_next_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "bitrix_contact_id" text;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "bitrix_error" text;--> statement-breakpoint
CREATE INDEX "leads_bitrix_due_idx" ON "leads" USING btree ("bitrix_next_at") WHERE "leads"."bitrix_status" = 'pending';