-- Idempotent repair for migrations marked "applied" but rolled back in PostgreSQL transactions.
-- Safe to run multiple times. Does not delete data.

-- 20260429000000_add_country_to_barbers_workplaces_and_country_config
ALTER TABLE "barbers" ADD COLUMN IF NOT EXISTS "country" TEXT DEFAULT 'VE';
ALTER TABLE "workplaces" ADD COLUMN IF NOT EXISTS "country" TEXT DEFAULT 'VE';

CREATE TABLE IF NOT EXISTS "country_configs" (
    "id"             TEXT NOT NULL,
    "code"           TEXT NOT NULL,
    "name"           TEXT NOT NULL,
    "timezone"       TEXT NOT NULL,
    "phonePrefix"    TEXT NOT NULL,
    "currency"       TEXT NOT NULL,
    "currencySymbol" TEXT NOT NULL,
    "isActive"       BOOLEAN NOT NULL DEFAULT true,
    "createdAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "country_configs_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "country_configs_code_key" ON "country_configs"("code");
CREATE INDEX IF NOT EXISTS "country_configs_isActive_idx" ON "country_configs"("isActive");
CREATE INDEX IF NOT EXISTS "country_configs_code_idx" ON "country_configs"("code");

-- 20260501120000_add_appointment_reminder_sent_at
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "reminder24hSentAt" TIMESTAMP(3);
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "reminder1hSentAt" TIMESTAMP(3);

-- 20260502140000_barber_currency_payment_options
DO $$
BEGIN
    CREATE TYPE "BarberPaymentOptionKind" AS ENUM ('TEMPLATE', 'CUSTOM');
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "supported_currencies" (
    "code"     TEXT NOT NULL,
    "symbol"   TEXT NOT NULL,
    "name"     TEXT NOT NULL,
    "decimals" INTEGER NOT NULL DEFAULT 2,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    CONSTRAINT "supported_currencies_pkey" PRIMARY KEY ("code")
);

CREATE TABLE IF NOT EXISTS "payment_method_templates" (
    "id"           TEXT NOT NULL,
    "key"          TEXT NOT NULL,
    "defaultLabel" TEXT NOT NULL,
    "defaultIcon"  TEXT,
    "category"     TEXT,
    "sortOrder"    INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "payment_method_templates_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "payment_method_templates_key_key"
  ON "payment_method_templates"("key");

CREATE TABLE IF NOT EXISTS "payment_method_template_countries" (
    "templateId"  TEXT NOT NULL,
    "countryCode" TEXT NOT NULL,
    CONSTRAINT "payment_method_template_countries_pkey" PRIMARY KEY ("templateId", "countryCode")
);

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'payment_method_template_countries_templateId_fkey'
    ) THEN
        ALTER TABLE "payment_method_template_countries"
          ADD CONSTRAINT "payment_method_template_countries_templateId_fkey"
          FOREIGN KEY ("templateId") REFERENCES "payment_method_templates"("id")
          ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS "payment_method_template_countries_countryCode_idx"
  ON "payment_method_template_countries"("countryCode");

CREATE TABLE IF NOT EXISTS "barber_payment_options" (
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
    "updatedAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "barber_payment_options_pkey" PRIMARY KEY ("id")
);

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'barber_payment_options_barberId_fkey') THEN
        ALTER TABLE "barber_payment_options"
          ADD CONSTRAINT "barber_payment_options_barberId_fkey"
          FOREIGN KEY ("barberId") REFERENCES "barbers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'barber_payment_options_templateId_fkey') THEN
        ALTER TABLE "barber_payment_options"
          ADD CONSTRAINT "barber_payment_options_templateId_fkey"
          FOREIGN KEY ("templateId") REFERENCES "payment_method_templates"("id")
          ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS "barber_payment_options_barberId_idx"
  ON "barber_payment_options"("barberId");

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
