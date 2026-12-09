-- The office can correct what a driver sent; the driver's own values are kept beside it.
ALTER TYPE "AuditAction" ADD VALUE 'VEHICLE_FAULT_EDITED';
ALTER TYPE "AuditAction" ADD VALUE 'DRIVER_FUEL_ENTRY_EDITED';

ALTER TABLE "driver_fuel_entries" ADD COLUMN "officeEditedAt" TIMESTAMP(3),
ADD COLUMN "originalValues" JSONB;

ALTER TABLE "vehicle_faults" ADD COLUMN "officeEditedAt" TIMESTAMP(3),
ADD COLUMN "originalValues" JSONB;

ALTER TABLE "driver_trip_report_expenses" ADD COLUMN "originalValues" JSONB;
