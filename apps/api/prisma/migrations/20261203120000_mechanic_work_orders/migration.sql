-- CreateEnum
CREATE TYPE "VehicleWorkOrderStatus" AS ENUM ('DIAGNOSIS', 'IN_REPAIR', 'WAITING_PART', 'DONE');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AuditAction" ADD VALUE 'VEHICLE_FAULT_CHECKED';
ALTER TYPE "AuditAction" ADD VALUE 'VEHICLE_WORK_ORDER_SAVED';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "VehicleFaultStatus" ADD VALUE 'WAITING_PART';
ALTER TYPE "VehicleFaultStatus" ADD VALUE 'NOT_A_FAULT';

-- CreateTable
CREATE TABLE "vehicle_work_orders" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "vehicleId" TEXT NOT NULL,
    "faultId" TEXT,
    "mechanicId" TEXT,
    "status" "VehicleWorkOrderStatus" NOT NULL DEFAULT 'IN_REPAIR',
    "startedAt" TEXT,
    "odometerKm" INTEGER,
    "workDone" TEXT NOT NULL DEFAULT '',
    "partsUsed" TEXT NOT NULL DEFAULT '',
    "laborHours" DOUBLE PRECISION,
    "externalService" BOOLEAN NOT NULL DEFAULT false,
    "externalServiceName" TEXT,
    "externalAmount" DOUBLE PRECISION,
    "receiptFileId" TEXT,
    "beforePhotoFileId" TEXT,
    "afterPhotoFileId" TEXT,
    "waitingPart" TEXT,
    "partExpectedAt" DATE,
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "vehicle_work_orders_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "vehicle_work_orders_faultId_key" ON "vehicle_work_orders"("faultId");

-- CreateIndex
CREATE UNIQUE INDEX "vehicle_work_orders_receiptFileId_key" ON "vehicle_work_orders"("receiptFileId");

-- CreateIndex
CREATE UNIQUE INDEX "vehicle_work_orders_beforePhotoFileId_key" ON "vehicle_work_orders"("beforePhotoFileId");

-- CreateIndex
CREATE UNIQUE INDEX "vehicle_work_orders_afterPhotoFileId_key" ON "vehicle_work_orders"("afterPhotoFileId");

-- CreateIndex
CREATE INDEX "vehicle_work_orders_organizationId_status_idx" ON "vehicle_work_orders"("organizationId", "status");

-- CreateIndex
CREATE INDEX "vehicle_work_orders_vehicleId_createdAt_idx" ON "vehicle_work_orders"("vehicleId", "createdAt");

-- CreateIndex
CREATE INDEX "vehicle_work_orders_mechanicId_idx" ON "vehicle_work_orders"("mechanicId");

-- CreateIndex
CREATE UNIQUE INDEX "vehicle_work_orders_organizationId_number_key" ON "vehicle_work_orders"("organizationId", "number");

-- AddForeignKey
ALTER TABLE "vehicle_work_orders" ADD CONSTRAINT "vehicle_work_orders_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicle_work_orders" ADD CONSTRAINT "vehicle_work_orders_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "vehicles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicle_work_orders" ADD CONSTRAINT "vehicle_work_orders_faultId_fkey" FOREIGN KEY ("faultId") REFERENCES "vehicle_faults"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicle_work_orders" ADD CONSTRAINT "vehicle_work_orders_mechanicId_fkey" FOREIGN KEY ("mechanicId") REFERENCES "drivers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicle_work_orders" ADD CONSTRAINT "vehicle_work_orders_receiptFileId_fkey" FOREIGN KEY ("receiptFileId") REFERENCES "FileObject"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicle_work_orders" ADD CONSTRAINT "vehicle_work_orders_beforePhotoFileId_fkey" FOREIGN KEY ("beforePhotoFileId") REFERENCES "FileObject"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicle_work_orders" ADD CONSTRAINT "vehicle_work_orders_afterPhotoFileId_fkey" FOREIGN KEY ("afterPhotoFileId") REFERENCES "FileObject"("id") ON DELETE SET NULL ON UPDATE CASCADE;

