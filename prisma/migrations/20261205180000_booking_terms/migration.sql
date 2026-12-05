ALTER TABLE "assistant_settings"
  ADD COLUMN "collectionMode" TEXT NOT NULL DEFAULT 'none',
  ADD COLUMN "depositPercent" INTEGER,
  ADD COLUMN "holdMinutes" INTEGER NOT NULL DEFAULT 15;

ALTER TABLE "appointments"
  ADD COLUMN "requiredAmount" DOUBLE PRECISION,
  ADD COLUMN "balanceDue" DOUBLE PRECISION,
  ADD COLUMN "holdUntil" TIMESTAMP(3);
