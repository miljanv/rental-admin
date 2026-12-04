-- Marks a vehicle the mechanic changed until the office opens its maintenance tab.
ALTER TABLE "vehicles" ADD COLUMN "workshopUpdatedAt" TIMESTAMP(3);
