-- A vehicle bill for the whole fleet, split evenly across vehicles in per-vehicle reports.
ALTER TABLE "company_expenses" ADD COLUMN "allVehicles" BOOLEAN NOT NULL DEFAULT false;
