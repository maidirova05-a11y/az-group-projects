CREATE TABLE "team_certificates" (
	"id" serial PRIMARY KEY NOT NULL,
	"registration_id" integer,
	"draft_hash" text NOT NULL,
	"file_name" text NOT NULL,
	"mime" text NOT NULL,
	"size" integer NOT NULL,
	"sha256" text NOT NULL,
	"data" "bytea" NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"reject_reason" text DEFAULT '' NOT NULL,
	"reviewed_by" integer,
	"reviewed_at" timestamp with time zone,
	"ip_hash" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "team_cert_reg_idx" ON "team_certificates" USING btree ("registration_id");--> statement-breakpoint
CREATE INDEX "team_cert_draft_idx" ON "team_certificates" USING btree ("draft_hash","created_at");--> statement-breakpoint
CREATE INDEX "team_cert_ip_idx" ON "team_certificates" USING btree ("ip_hash","created_at");