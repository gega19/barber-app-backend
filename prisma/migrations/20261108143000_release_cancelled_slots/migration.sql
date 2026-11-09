BEGIN;

-- Preserve the history of cancellations while allowing the slot to be booked again.
-- Keep database-level protection against concurrent active reservations.
CREATE UNIQUE INDEX "appointments_active_slot_key"
ON "appointments" ("barberId", "date", "time")
WHERE "status" <> 'CANCELLED';

DROP INDEX "appointments_barberId_date_time_key";
CREATE INDEX "appointments_barberId_date_time_idx"
ON "appointments" ("barberId", "date", "time");

COMMIT;
