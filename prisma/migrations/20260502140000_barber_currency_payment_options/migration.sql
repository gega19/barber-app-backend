-- Barber price currency (single catalog) + per-barber payment options (template or custom)

CREATE TYPE "BarberPaymentOptionKind" AS ENUM ('TEMPLATE', 'CUSTOM');

CREATE TABLE "supported_currencies" (
    "code"     TEXT NOT NULL,
    "symbol"   TEXT NOT NULL,
    "name"     TEXT NOT NULL,
    "decimals" INTEGER NOT NULL DEFAULT 2,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "supported_currencies_pkey" PRIMARY KEY ("code")
);

CREATE TABLE "payment_method_templates" (
    "id"           TEXT NOT NULL,
    "key"          TEXT NOT NULL,
    "defaultLabel" TEXT NOT NULL,
    "defaultIcon"  TEXT,
    "category"     TEXT,
    "sortOrder"    INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "payment_method_templates_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "payment_method_templates_key_key" ON "payment_method_templates"("key");

CREATE TABLE "payment_method_template_countries" (
    "templateId"  TEXT NOT NULL,
    "countryCode" TEXT NOT NULL,

    CONSTRAINT "payment_method_template_countries_pkey" PRIMARY KEY ("templateId", "countryCode"),
    CONSTRAINT "payment_method_template_countries_templateId_fkey"
      FOREIGN KEY ("templateId") REFERENCES "payment_method_templates"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "payment_method_template_countries_countryCode_idx"
  ON "payment_method_template_countries"("countryCode");

CREATE TABLE "barber_payment_options" (
    "id"            TEXT NOT NULL,
    "barberId"      TEXT NOT NULL,
    "kind"          "BarberPaymentOptionKind" NOT NULL,
    "templateId"    TEXT,
    "label"         TEXT NOT NULL,
    "icon"          TEXT,
    "instructions"  JSONB,
    "sortOrder"     INTEGER NOT NULL DEFAULT 0,
    "isEnabled"     BOOLEAN NOT NULL DEFAULT true,
    "createdAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"     TIMESTAMP(3) NOT NULL,

    CONSTRAINT "barber_payment_options_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "barber_payment_options_barberId_fkey"
      FOREIGN KEY ("barberId") REFERENCES "barbers"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "barber_payment_options_templateId_fkey"
      FOREIGN KEY ("templateId") REFERENCES "payment_method_templates"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX "barber_payment_options_barberId_idx" ON "barber_payment_options"("barberId");

ALTER TABLE "barbers" ADD COLUMN IF NOT EXISTS "priceCurrencyCode" TEXT;

ALTER TABLE "barbers" DROP CONSTRAINT IF EXISTS "barbers_priceCurrencyCode_fkey";
ALTER TABLE "barbers"
  ADD CONSTRAINT "barbers_priceCurrencyCode_fkey"
  FOREIGN KEY ("priceCurrencyCode") REFERENCES "supported_currencies"("code")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "barberPaymentOptionId" TEXT;

ALTER TABLE "appointments" DROP CONSTRAINT IF EXISTS "appointments_barberPaymentOptionId_fkey";
ALTER TABLE "appointments"
  ADD CONSTRAINT "appointments_barberPaymentOptionId_fkey"
  FOREIGN KEY ("barberPaymentOptionId") REFERENCES "barber_payment_options"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
