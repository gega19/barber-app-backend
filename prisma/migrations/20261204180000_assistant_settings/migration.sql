CREATE TABLE "assistant_settings" (
  "barberId" TEXT PRIMARY KEY,
  "bookings" BOOLEAN NOT NULL DEFAULT false,
  "payments" BOOLEAN NOT NULL DEFAULT false,
  "reminders" BOOLEAN NOT NULL DEFAULT false,
  "summaries" BOOLEAN NOT NULL DEFAULT false,
  "whatsappConnectorId" TEXT,
  "whatsappName" TEXT,
  "whatsappPreview" BOOLEAN NOT NULL DEFAULT false,
  "updatedAt" TIMESTAMP(3) NOT NULL
);
