ALTER TABLE "trip_expenses" ADD COLUMN "tripDriverId" TEXT;

-- Existing expenses can be attributed without guessing only when the trip had
-- exactly one driver. Multi-driver trips stay unassigned for manual review.
UPDATE "trip_expenses" AS expense
SET "tripDriverId" = assignment."id"
FROM (
  SELECT "tripId", MIN("id") AS "id"
  FROM "trip_drivers"
  GROUP BY "tripId"
  HAVING COUNT(*) = 1
) AS assignment
WHERE assignment."tripId" = expense."tripId"
  AND expense."paymentMethod" = 'CASH';

ALTER TABLE "trip_expenses"
ADD CONSTRAINT "trip_expenses_tripDriverId_fkey"
FOREIGN KEY ("tripDriverId") REFERENCES "trip_drivers"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "trip_expenses_tripDriverId_idx" ON "trip_expenses"("tripDriverId");
