-- A stornoed invoice whose trips were billed again keeps its own void day and supply date, because
-- the trips then describe the new invoice.
ALTER TYPE "AuditAction" ADD VALUE 'SEF_INVOICE_REISSUED';

ALTER TABLE "sef_invoices" ADD COLUMN "voidedAt" TIMESTAMP(3),
ADD COLUMN "voidedSupplyDate" DATE;
