-- Outgoing invoices sent through SEF (Sistem e-faktura). Additive only.
ALTER TYPE "AuditAction" ADD VALUE 'SEF_INVOICE_SENT';
ALTER TYPE "AuditAction" ADD VALUE 'SEF_INVOICE_CANCELLED';
ALTER TYPE "AuditAction" ADD VALUE 'SEF_INVOICE_STORNO';

ALTER TABLE "organizations"
  ADD COLUMN "sefBankAccount" TEXT,
  ADD COLUMN "sefPaymentDays" INTEGER NOT NULL DEFAULT 15;

-- JBKJS of a public institution buyer.
ALTER TABLE "partners" ADD COLUMN "jbkjs" TEXT;

CREATE TYPE "SefInvoiceTargetType" AS ENUM ('TRIP', 'TRIP_SERIES_MONTH');

CREATE TYPE "SefInvoiceStatus" AS ENUM (
  'PENDING', 'FAILED', 'NEW', 'DRAFT', 'SENDING', 'SENT', 'APPROVED', 'REJECTED',
  'CANCELLED', 'STORNO', 'PAID', 'OVERDUE', 'ARCHIVED', 'DELETED', 'MISTAKE', 'UNKNOWN'
);

CREATE TABLE "sef_invoices" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "targetType" "SefInvoiceTargetType" NOT NULL,
    "targetId" TEXT NOT NULL,
    "invoiceNumber" TEXT NOT NULL,
    "environment" "SefEnvironment" NOT NULL,
    "requestId" TEXT NOT NULL,
    "status" "SefInvoiceStatus" NOT NULL DEFAULT 'PENDING',
    "sefInvoiceId" TEXT,
    "sefSalesInvoiceId" TEXT,
    "sefPurchaseInvoiceId" TEXT,
    "lastError" TEXT,
    "netAmount" DOUBLE PRECISION NOT NULL,
    "vatAmount" DOUBLE PRECISION NOT NULL,
    "grossAmount" DOUBLE PRECISION NOT NULL,
    "ublXml" TEXT NOT NULL,
    "sentById" TEXT,
    "sentAt" TIMESTAMP(3),
    "statusCheckedAt" TIMESTAMP(3),
    "cancelComment" TEXT,
    "stornoNumber" TEXT,
    "stornoComment" TEXT,
    "partnerId" TEXT,
    "contractNumber" TEXT,
    "orderNumber" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sef_invoices_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "sef_invoices_requestId_key" ON "sef_invoices"("requestId");
CREATE INDEX "sef_invoices_organizationId_targetType_targetId_idx" ON "sef_invoices"("organizationId", "targetType", "targetId");
CREATE INDEX "sef_invoices_organizationId_partnerId_idx" ON "sef_invoices"("organizationId", "partnerId");

ALTER TABLE "sef_invoices" ADD CONSTRAINT "sef_invoices_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "sef_invoices" ADD CONSTRAINT "sef_invoices_sentById_fkey" FOREIGN KEY ("sentById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
