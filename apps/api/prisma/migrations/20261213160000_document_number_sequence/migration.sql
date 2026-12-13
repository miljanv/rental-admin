-- Invoice (Račun) and proforma (Predračun) numbers must never repeat. Until now the next number
-- was "documents this year + 1", so deleting a trip (which deleted its document) let a later
-- document take a number already issued. From here on:
--   * a document keeps its organization and survives its trip (voided, tripId set to NULL);
--   * numbers come from a per-firm, per-type, per-year counter that only grows;
--   * the database refuses two documents with the same number in one firm.
-- Existing numbers are not changed.

ALTER TYPE "AuditAction" ADD VALUE 'INVOICE_VOIDED';

ALTER TABLE "trip_billing_documents"
ADD COLUMN "organizationId" TEXT,
ADD COLUMN "voidedAt" TIMESTAMP(3),
ADD COLUMN "customerName" TEXT;

UPDATE "trip_billing_documents" AS document
SET "organizationId" = trip."organizationId"
FROM "trips" AS trip
WHERE trip."id" = document."tripId";

ALTER TABLE "trip_billing_documents" ALTER COLUMN "organizationId" SET NOT NULL;

-- Stop here, before any constraint, if numbers already repeat: renumbering issued invoices is not
-- something a migration may do. The failed deploy leaves the previous version running.
DO $$
DECLARE
  duplicates TEXT;
BEGIN
  SELECT string_agg(format('%s (%s x)', "documentNumber", copies), ', ')
  INTO duplicates
  FROM (
    SELECT "documentNumber", COUNT(*) AS copies
    FROM "trip_billing_documents"
    GROUP BY "organizationId", "documentNumber"
    HAVING COUNT(*) > 1
  ) AS repeated;

  IF duplicates IS NOT NULL THEN
    RAISE EXCEPTION 'Duplicate trip document numbers must be resolved first: %', duplicates;
  END IF;
END $$;

ALTER TABLE "trip_billing_documents" DROP CONSTRAINT "trip_billing_documents_tripId_fkey";
ALTER TABLE "trip_billing_documents" ALTER COLUMN "tripId" DROP NOT NULL;
ALTER TABLE "trip_billing_documents" ADD CONSTRAINT "trip_billing_documents_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "trips"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "trip_billing_documents" ADD CONSTRAINT "trip_billing_documents_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX "trip_billing_documents_organizationId_idx" ON "trip_billing_documents"("organizationId");
CREATE UNIQUE INDEX "trip_billing_documents_organizationId_documentNumber_key" ON "trip_billing_documents"("organizationId", "documentNumber");

CREATE TABLE "document_number_sequences" (
    "organizationId" TEXT NOT NULL,
    "type" "TripBillingDocumentType" NOT NULL,
    "year" INTEGER NOT NULL,
    "lastNumber" INTEGER NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "document_number_sequences_pkey" PRIMARY KEY ("organizationId","type","year")
);

ALTER TABLE "document_number_sequences" ADD CONSTRAINT "document_number_sequences_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Each counter starts at the highest number already issued, e.g. RC-2026-0008 -> 8.
INSERT INTO "document_number_sequences" ("organizationId", "type", "year", "lastNumber", "updatedAt")
SELECT
  "organizationId",
  "type",
  substring("documentNumber" from '^[A-Z]+-([0-9]{4})-')::INTEGER,
  MAX(substring("documentNumber" from '-([0-9]+)$')::INTEGER),
  CURRENT_TIMESTAMP
FROM "trip_billing_documents"
WHERE "documentNumber" ~ '^[A-Z]+-[0-9]{4}-[0-9]+$'
GROUP BY 1, 2, 3;
