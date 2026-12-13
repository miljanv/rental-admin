-- Diesel and AdBlue have independent fill-up sequences. Recalculate every
-- existing row from the closest strictly lower odometer of the same type so
-- backdated entries and the old cross-type calculation cannot leave stale data.
WITH derived AS (
  SELECT
    current_log."id",
    previous_log."odometerKm" AS "previousOdometerKm",
    current_log."odometerKm" - previous_log."odometerKm" AS "calculatedKmDriven",
    CASE
      WHEN previous_log."odometerKm" IS NULL THEN NULL
      WHEN current_log."odometerKm" <= previous_log."odometerKm" THEN NULL
      ELSE ROUND(
        (
          current_log."litersFilled"::numeric
          / (current_log."odometerKm" - previous_log."odometerKm")::numeric
        ) * 100,
        2
      )::double precision
    END AS "calculatedConsumptionPer100Km"
  FROM "fuel_logs" AS current_log
  LEFT JOIN LATERAL (
    SELECT MAX(earlier_log."odometerKm") AS "odometerKm"
    FROM "fuel_logs" AS earlier_log
    WHERE earlier_log."vehicleId" = current_log."vehicleId"
      AND earlier_log."fuelType" = current_log."fuelType"
      AND earlier_log."odometerKm" < current_log."odometerKm"
  ) AS previous_log ON true
)
UPDATE "fuel_logs" AS fuel_log
SET
  "kmDriven" = derived."calculatedKmDriven",
  "consumptionPer100Km" = derived."calculatedConsumptionPer100Km"
FROM derived
WHERE fuel_log."id" = derived."id";

CREATE INDEX "fuel_logs_vehicleId_fuelType_odometerKm_idx"
ON "fuel_logs"("vehicleId", "fuelType", "odometerKm");
