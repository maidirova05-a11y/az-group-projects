ALTER TABLE "team_certificates" ADD COLUMN "ocr_status" text;--> statement-breakpoint
ALTER TABLE "team_certificates" ADD COLUMN "ocr_date" date;--> statement-breakpoint
ALTER TABLE "team_certificates" ADD COLUMN "ocr_dates" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "team_certificates" ADD COLUMN "ocr_confidence" integer;--> statement-breakpoint
ALTER TABLE "team_certificates" ADD COLUMN "ocr_text" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "team_certificates" ADD COLUMN "ocr_text_layer" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "team_certificates" ADD COLUMN "ocr_checked_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "team_cert_sha_idx" ON "team_certificates" USING btree ("sha256");