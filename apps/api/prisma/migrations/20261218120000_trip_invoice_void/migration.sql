-- A trip invoice rejected by the buyer on SEF or stornoed leaves receivables, revenue and VAT.
ALTER TABLE "trips" ADD COLUMN "invoiceVoidedAt" TIMESTAMP(3),
ADD COLUMN "invoiceVoidStatus" "SefInvoiceStatus";

-- Trips whose latest SEF invoice is already rejected or stornoed.
WITH latest AS (
  SELECT DISTINCT ON ("organizationId", "targetType", "targetId")
    "organizationId", "targetType", "targetId", "status", "statusCheckedAt", "updatedAt"
  FROM "sef_invoices"
  ORDER BY "organizationId", "targetType", "targetId", "createdAt" DESC
)
UPDATE "trips" t
SET "invoiceVoidedAt" = COALESCE(l."statusCheckedAt", l."updatedAt"),
    "invoiceVoidStatus" = l."status"
FROM latest l
WHERE l."status" IN ('REJECTED', 'STORNO')
  AND t."organizationId" = l."organizationId"
  AND (
    (l."targetType" = 'TRIP' AND t."id" = l."targetId")
    OR (l."targetType" = 'TRIP_SERIES_MONTH' AND t."invoiceGroupId" = l."targetId")
  );
