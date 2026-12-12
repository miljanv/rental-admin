-- Incoming SEF invoices: accept / reject audit and the expense made from an invoice. Additive only.
ALTER TYPE "AuditAction" ADD VALUE 'SEF_PURCHASE_INVOICE_ACCEPTED';
ALTER TYPE "AuditAction" ADD VALUE 'SEF_PURCHASE_INVOICE_REJECTED';

ALTER TABLE "company_expenses" ADD COLUMN "sefPurchaseInvoiceId" TEXT;

CREATE UNIQUE INDEX "company_expenses_organizationId_sefPurchaseInvoiceId_key" ON "company_expenses"("organizationId", "sefPurchaseInvoiceId");
