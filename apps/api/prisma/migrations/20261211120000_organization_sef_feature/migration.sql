-- SEF (Sistem e-faktura) is a paid extra per organization; off until the superadmin switches it on.
-- Each firm stores its own SEF API key, encrypted by the API.
CREATE TYPE "SefEnvironment" AS ENUM ('DEMO', 'PRODUCTION');

ALTER TYPE "AuditAction" ADD VALUE 'SEF_SETTINGS_CHANGED';

ALTER TABLE "organizations"
  ADD COLUMN "sefEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "sefApiKeyEncrypted" TEXT,
  ADD COLUMN "sefApiKeyUpdatedAt" TIMESTAMP(3),
  ADD COLUMN "sefEnvironment" "SefEnvironment" NOT NULL DEFAULT 'DEMO';
