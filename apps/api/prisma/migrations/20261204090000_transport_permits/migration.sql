-- Dozvole zadužene kod ministarstva: three months to use or return each one.
CREATE TABLE "transport_permits" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "country" TEXT,
    "assignedAt" DATE NOT NULL,
    "returnedAt" DATE,
    "tripId" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "transport_permits_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "transport_permits_organizationId_returnedAt_idx" ON "transport_permits"("organizationId", "returnedAt");
CREATE INDEX "transport_permits_tripId_idx" ON "transport_permits"("tripId");

ALTER TABLE "transport_permits" ADD CONSTRAINT "transport_permits_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "transport_permits" ADD CONSTRAINT "transport_permits_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "trips"("id") ON DELETE SET NULL ON UPDATE CASCADE;
