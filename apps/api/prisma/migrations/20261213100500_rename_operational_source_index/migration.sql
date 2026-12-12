-- The unique index from 20261212235500 has a name over 63 characters, so PostgreSQL truncated it
-- differently from the name Prisma expects. Rename it so later migrations see no drift.
ALTER INDEX "company_expenses_organizationId_operationalSourceType_operation" RENAME TO "company_expenses_organizationId_operationalSourceType_opera_key";
