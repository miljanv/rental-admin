-- Workshop portal is a paid extra per organization; off until the superadmin switches it on.
ALTER TYPE "AuditAction" ADD VALUE 'ORGANIZATION_FEATURES_CHANGED';

ALTER TABLE "organizations" ADD COLUMN "workshopEnabled" BOOLEAN NOT NULL DEFAULT false;
