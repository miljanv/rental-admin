-- Optional invoice series for SEF invoice numbers (e.g. "RN002" → 26-RN002000424).
ALTER TABLE "organizations" ADD COLUMN "sefInvoiceSeries" TEXT;
