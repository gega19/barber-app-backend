-- Add reminder tracking columns for cron-based push reminders
ALTER TABLE "appointments"
  ADD COLUMN IF NOT EXISTS "reminder24hSentAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "reminder1hSentAt" TIMESTAMP(3);
