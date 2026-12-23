-- AlterTable
ALTER TABLE "appointments" ADD COLUMN     "rewardLabel" TEXT;

-- CreateTable
CREATE TABLE "loyalty_programs" (
    "id" TEXT NOT NULL,
    "barberId" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "delivery" TEXT NOT NULL DEFAULT 'auto',
    "rewards" JSONB NOT NULL,
    "stampDays" INTEGER,
    "rewardDays" INTEGER NOT NULL DEFAULT 60,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "loyalty_programs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "loyalty_cards" (
    "id" TEXT NOT NULL,
    "programId" TEXT NOT NULL,
    "userId" TEXT,
    "phone" TEXT,
    "rewards" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "loyalty_cards_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "loyalty_stamps" (
    "id" TEXT NOT NULL,
    "cardId" TEXT NOT NULL,
    "appointmentId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "loyalty_stamps_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "loyalty_rewards" (
    "id" TEXT NOT NULL,
    "cardId" TEXT NOT NULL,
    "visits" INTEGER NOT NULL,
    "barberId" TEXT NOT NULL,
    "userId" TEXT,
    "phone" TEXT,
    "type" TEXT NOT NULL,
    "percent" INTEGER NOT NULL,
    "serviceIds" TEXT[],
    "status" TEXT NOT NULL DEFAULT 'AVAILABLE',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "appointmentId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "loyalty_rewards_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "loyalty_programs_barberId_key" ON "loyalty_programs"("barberId");

-- CreateIndex
CREATE INDEX "loyalty_cards_programId_status_idx" ON "loyalty_cards"("programId", "status");

-- CreateIndex
CREATE INDEX "loyalty_cards_userId_idx" ON "loyalty_cards"("userId");

-- CreateIndex
CREATE INDEX "loyalty_cards_phone_idx" ON "loyalty_cards"("phone");

-- CreateIndex
CREATE UNIQUE INDEX "loyalty_stamps_appointmentId_key" ON "loyalty_stamps"("appointmentId");

-- CreateIndex
CREATE INDEX "loyalty_stamps_cardId_idx" ON "loyalty_stamps"("cardId");

-- CreateIndex
CREATE UNIQUE INDEX "loyalty_rewards_appointmentId_key" ON "loyalty_rewards"("appointmentId");

-- CreateIndex
CREATE INDEX "loyalty_rewards_userId_status_idx" ON "loyalty_rewards"("userId", "status");

-- CreateIndex
CREATE INDEX "loyalty_rewards_phone_idx" ON "loyalty_rewards"("phone");

-- CreateIndex
CREATE UNIQUE INDEX "loyalty_rewards_cardId_visits_key" ON "loyalty_rewards"("cardId", "visits");

-- AddForeignKey
ALTER TABLE "loyalty_programs" ADD CONSTRAINT "loyalty_programs_barberId_fkey" FOREIGN KEY ("barberId") REFERENCES "barbers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_cards" ADD CONSTRAINT "loyalty_cards_programId_fkey" FOREIGN KEY ("programId") REFERENCES "loyalty_programs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_cards" ADD CONSTRAINT "loyalty_cards_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_stamps" ADD CONSTRAINT "loyalty_stamps_cardId_fkey" FOREIGN KEY ("cardId") REFERENCES "loyalty_cards"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_stamps" ADD CONSTRAINT "loyalty_stamps_appointmentId_fkey" FOREIGN KEY ("appointmentId") REFERENCES "appointments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_rewards" ADD CONSTRAINT "loyalty_rewards_cardId_fkey" FOREIGN KEY ("cardId") REFERENCES "loyalty_cards"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_rewards" ADD CONSTRAINT "loyalty_rewards_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_rewards" ADD CONSTRAINT "loyalty_rewards_appointmentId_fkey" FOREIGN KEY ("appointmentId") REFERENCES "appointments"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- One live card per client and program (Prisma cannot model partial indexes).
CREATE UNIQUE INDEX "loyalty_cards_live_user_key" ON "loyalty_cards"("programId", "userId") WHERE "status" = 'ACTIVE' AND "userId" IS NOT NULL;
CREATE UNIQUE INDEX "loyalty_cards_live_phone_key" ON "loyalty_cards"("programId", "phone") WHERE "status" = 'ACTIVE' AND "phone" IS NOT NULL;
