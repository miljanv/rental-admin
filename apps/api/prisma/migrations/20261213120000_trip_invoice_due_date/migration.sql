-- Additive: an account invoice keeps its payment due date for the receivables aging report.
-- Existing rows stay NULL and fall due the firm's payment days after the invoice date.
ALTER TABLE "trips" ADD COLUMN "invoiceDueDate" DATE;
