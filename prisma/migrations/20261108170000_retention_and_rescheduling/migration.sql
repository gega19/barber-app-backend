ALTER TABLE "appointments" ADD COLUMN "referenceImageUrl" TEXT;
CREATE TABLE "cut_preferences" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "userId" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "barberId" TEXT NOT NULL REFERENCES "barbers"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "notes" TEXT NOT NULL DEFAULT '', "referenceImageUrl" TEXT, "intervalDays" INTEGER,
  "nextReminderAt" TIMESTAMP(3), "lastReminderSentAt" TIMESTAMP(3), "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "cut_preferences_interval_check" CHECK ("intervalDays" IS NULL OR "intervalDays" BETWEEN 7 AND 90)
);
CREATE UNIQUE INDEX "cut_preferences_userId_barberId_key" ON "cut_preferences"("userId", "barberId");
CREATE INDEX "cut_preferences_nextReminderAt_idx" ON "cut_preferences"("nextReminderAt");
CREATE TABLE "appointment_reschedules" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "appointmentId" TEXT NOT NULL REFERENCES "appointments"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "actorId" TEXT NOT NULL, "previousDate" TIMESTAMP(3) NOT NULL, "previousTime" TEXT NOT NULL,
  "newDate" TIMESTAMP(3) NOT NULL, "newTime" TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "appointment_reschedules_appointmentId_idx" ON "appointment_reschedules"("appointmentId");
