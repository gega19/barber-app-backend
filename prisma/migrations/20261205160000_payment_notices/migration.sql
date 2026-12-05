CREATE TABLE "payment_notices" (
  "reference" TEXT PRIMARY KEY,
  "appointmentId" TEXT,
  "amount" DOUBLE PRECISION NOT NULL,
  "currency" TEXT NOT NULL,
  "outcome" TEXT NOT NULL,
  "reason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX "payment_notices_outcome_idx" ON "payment_notices"("outcome");
