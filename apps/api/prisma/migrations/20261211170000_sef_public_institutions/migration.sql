-- SEF invoices to public institutions: the buyer's JBKJS and its contract / order number. Additive only.
ALTER TABLE "partners" ADD COLUMN "jbkjs" TEXT;

ALTER TABLE "sef_invoices"
  ADD COLUMN "partnerId" TEXT,
  ADD COLUMN "contractNumber" TEXT,
  ADD COLUMN "orderNumber" TEXT;

CREATE INDEX "sef_invoices_organizationId_partnerId_idx" ON "sef_invoices"("organizationId", "partnerId");
