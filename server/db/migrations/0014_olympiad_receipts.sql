CREATE TYPE "public"."olympiad_status" AS ENUM('new', 'receipt', 'confirmed', 'rejected', 'cancelled', 'spam');--> statement-breakpoint
CREATE TABLE "olympiad_registrations" (
	"id" serial PRIMARY KEY NOT NULL,
	"site" text NOT NULL,
	"track" text NOT NULL,
	"stage" text NOT NULL,
	"participant_name" text NOT NULL,
	"phone" text NOT NULL,
	"email" text,
	"answers" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"offer" text NOT NULL,
	"offer_accepted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"lang" text,
	"referrer" text,
	"utm" jsonb,
	"token_hash" text NOT NULL,
	"status" "olympiad_status" DEFAULT 'new' NOT NULL,
	"reject_reason" text DEFAULT '' NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"receipt_at" timestamp with time zone,
	"confirmed_at" timestamp with time zone,
	"ip_hash" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "receipts" (
	"id" serial PRIMARY KEY NOT NULL,
	"owner_kind" text NOT NULL,
	"owner_id" integer NOT NULL,
	"file_name" text NOT NULL,
	"mime" text NOT NULL,
	"size" integer NOT NULL,
	"data" "bytea" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "registrations" ADD COLUMN "receipt_token_hash" text;--> statement-breakpoint
ALTER TABLE "registrations" ADD COLUMN "receipt_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "olympiad_reg_status_idx" ON "olympiad_registrations" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "olympiad_reg_site_idx" ON "olympiad_registrations" USING btree ("site","track","stage");--> statement-breakpoint
CREATE INDEX "olympiad_reg_phone_created_idx" ON "olympiad_registrations" USING btree ("phone","created_at");--> statement-breakpoint
CREATE INDEX "olympiad_reg_ip_created_idx" ON "olympiad_registrations" USING btree ("ip_hash","created_at");--> statement-breakpoint
CREATE INDEX "receipts_owner_idx" ON "receipts" USING btree ("owner_kind","owner_id");