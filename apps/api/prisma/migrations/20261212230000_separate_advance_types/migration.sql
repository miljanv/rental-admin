CREATE TYPE "AdvanceType" AS ENUM ('DRIVER_ADVANCE', 'SUPPLIER_ADVANCE');

ALTER TABLE "transactions" ADD COLUMN "advanceType" "AdvanceType";

UPDATE "transactions"
SET "advanceType" = CASE
  WHEN "sourceType" = 'TRIP_DRIVER_ADVANCE' THEN 'DRIVER_ADVANCE'::"AdvanceType"
  ELSE 'SUPPLIER_ADVANCE'::"AdvanceType"
END
WHERE "isAdvance" = true;

ALTER TABLE "transactions"
ADD CONSTRAINT "transactions_advance_type_consistency"
CHECK (
  ("isAdvance" = false AND "advanceType" IS NULL)
  OR
  ("isAdvance" = true AND "advanceType" IS NOT NULL)
);

CREATE INDEX "transactions_advanceType_status_idx" ON "transactions"("advanceType", "status");
