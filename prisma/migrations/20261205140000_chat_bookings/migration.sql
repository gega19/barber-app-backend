ALTER TABLE "appointments" ADD COLUMN "agreedPrice" DOUBLE PRECISION;
ALTER TABLE "appointments" ADD COLUMN "agreedCurrency" TEXT;
ALTER TABLE "appointments" ADD COLUMN "chatRequestId" TEXT;

CREATE UNIQUE INDEX "appointments_chatRequestId_key" ON "appointments"("chatRequestId");
