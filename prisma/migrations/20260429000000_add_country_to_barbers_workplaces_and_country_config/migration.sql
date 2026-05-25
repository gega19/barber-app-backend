-- Migration: add_country_to_barbers_workplaces_and_country_config
-- Adds country field to barbers and workplaces tables
-- Creates country_configs table for LATAM country configuration

-- Add country column to barbers table (default VE for existing records)
ALTER TABLE "barbers" ADD COLUMN IF NOT EXISTS "country" TEXT DEFAULT 'VE';

-- Add country column to workplaces table (default VE for existing records)
ALTER TABLE "workplaces" ADD COLUMN IF NOT EXISTS "country" TEXT DEFAULT 'VE';

-- Create country_configs table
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
    "updatedAt"      TIMESTAMP(3) NOT NULL,

    CONSTRAINT "country_configs_pkey" PRIMARY KEY ("id")
);

-- Create unique index on country code
CREATE UNIQUE INDEX IF NOT EXISTS "country_configs_code_key" ON "country_configs"("code");

-- Create index on isActive for fast filtering
CREATE INDEX IF NOT EXISTS "country_configs_isActive_idx" ON "country_configs"("isActive");
CREATE INDEX IF NOT EXISTS "country_configs_code_idx" ON "country_configs"("code");

-- phone is already UNIQUE via PRIMARY KEY (20260203120000); only add named constraint if missing
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'phone_code_sends'::regclass
          AND contype = 'p'
    ) AND NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'phone_code_sends_phone_key'
          AND conrelid = 'phone_code_sends'::regclass
    ) AND NOT EXISTS (
        SELECT 1 FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE c.relname = 'phone_code_sends_phone_key'
          AND n.nspname = 'public'
    ) THEN
        ALTER TABLE "phone_code_sends" ADD CONSTRAINT "phone_code_sends_phone_key" UNIQUE ("phone");
    END IF;
END $$;
