-- Additive: an expense booked from an incoming SEF invoice keeps that invoice's status and due
-- date, so a later storno or cancellation on SEF can be flagged. No existing row changes.
ALTER TABLE "company_expenses"
ADD COLUMN "sefPurchaseStatus" TEXT,
ADD COLUMN "sefStatusCheckedAt" TIMESTAMP(3),
ADD COLUMN "dueDate" DATE;
