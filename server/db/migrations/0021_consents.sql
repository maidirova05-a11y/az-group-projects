ALTER TABLE "leads" ADD COLUMN "consent_version" text;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "consent_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "olympiad_registrations" ADD COLUMN "consent_version" text;--> statement-breakpoint
ALTER TABLE "olympiad_registrations" ADD COLUMN "consent_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "olympiad_registrations" ADD COLUMN "cross_border_consent" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "registrations" ADD COLUMN "consent_version" text;--> statement-breakpoint
ALTER TABLE "registrations" ADD COLUMN "consent_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "registrations" ADD COLUMN "cross_border_consent" boolean DEFAULT false NOT NULL;