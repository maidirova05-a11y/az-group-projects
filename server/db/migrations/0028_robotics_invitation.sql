ALTER TABLE "olympiad_registrations" ADD COLUMN "invitation_status" text;--> statement-breakpoint
ALTER TABLE "olympiad_registrations" ADD COLUMN "invitation_attempts" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "olympiad_registrations" ADD COLUMN "invitation_requested_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "olympiad_registrations" ADD COLUMN "invitation_next_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "olympiad_registrations" ADD COLUMN "invitation_sent_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "olympiad_registrations" ADD COLUMN "invitation_error" text;--> statement-breakpoint
CREATE INDEX "olympiad_reg_invitation_due_idx" ON "olympiad_registrations" USING btree ("invitation_next_at") WHERE "olympiad_registrations"."invitation_status" = 'pending';