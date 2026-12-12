CREATE TYPE "CompanyExpenseSourceType" AS ENUM ('FUEL_LOG', 'MAINTENANCE');

ALTER TABLE "company_expenses"
ADD COLUMN "operationalSourceType" "CompanyExpenseSourceType",
ADD COLUMN "operationalSourceId" TEXT;

ALTER TABLE "company_expenses"
ADD CONSTRAINT "company_expenses_operational_source_consistency"
CHECK (
  ("operationalSourceType" IS NULL AND "operationalSourceId" IS NULL)
  OR
  ("operationalSourceType" IS NOT NULL AND "operationalSourceId" IS NOT NULL)
);

CREATE UNIQUE INDEX "company_expenses_organizationId_operationalSourceType_operationalSourceId_key"
ON "company_expenses"("organizationId", "operationalSourceType", "operationalSourceId");

CREATE INDEX "company_expenses_operationalSourceType_operationalSourceId_idx"
ON "company_expenses"("operationalSourceType", "operationalSourceId");
