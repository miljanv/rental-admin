-- The Republic Treasury execution account is shared by many public institutions.
-- It cannot identify one partner or supplier, so remove any previously learned links.
-- Unlink only still-unallocated statement rows that were matched by that account;
-- rows explicitly matched by name or already allocated need a human decision.
WITH "sharedPartnerAccounts" AS (
  SELECT "organizationId", "partnerId"
  FROM "partner_bank_accounts"
  WHERE regexp_replace("accountNumber", '[[:space:]-]', '', 'g') IN (
    '840000000000162021',
    '840162021'
  )
)
UPDATE "transactions" AS transaction
SET
  "partnerId" = NULL,
  "partner" = NULL,
  "updatedAt" = CURRENT_TIMESTAMP
FROM "sharedPartnerAccounts" AS account
WHERE transaction."organizationId" = account."organizationId"
  AND transaction."partnerId" = account."partnerId"
  AND transaction."sourceType" = 'BANK_STATEMENT'
  AND transaction."type" = 'INCOME'
  AND COALESCE(transaction."note", '') NOT LIKE '%Kupac povezan po nazivu%'
  AND (
    regexp_replace(COALESCE(transaction."note", ''), '[[:space:]-]', '', 'g') LIKE '%Račun840000000000162021%'
    OR regexp_replace(COALESCE(transaction."note", ''), '[[:space:]-]', '', 'g') LIKE '%Račun840162021%'
  )
  AND NOT EXISTS (
    SELECT 1
    FROM "payment_allocations" AS allocation
    WHERE allocation."transactionId" = transaction."id"
  );

WITH "sharedSupplierAccounts" AS (
  SELECT "organizationId", "supplierId"
  FROM "supplier_bank_accounts"
  WHERE regexp_replace("accountNumber", '[[:space:]-]', '', 'g') IN (
    '840000000000162021',
    '840162021'
  )
)
UPDATE "transactions" AS transaction
SET
  "supplierId" = NULL,
  "supplier" = NULL,
  "updatedAt" = CURRENT_TIMESTAMP
FROM "sharedSupplierAccounts" AS account
WHERE transaction."organizationId" = account."organizationId"
  AND transaction."supplierId" = account."supplierId"
  AND transaction."sourceType" = 'BANK_STATEMENT'
  AND transaction."type" = 'EXPENSE'
  AND COALESCE(transaction."note", '') NOT LIKE '%Dobavljač povezan po nazivu%'
  AND (
    regexp_replace(COALESCE(transaction."note", ''), '[[:space:]-]', '', 'g') LIKE '%Račun840000000000162021%'
    OR regexp_replace(COALESCE(transaction."note", ''), '[[:space:]-]', '', 'g') LIKE '%Račun840162021%'
  )
  AND NOT EXISTS (
    SELECT 1
    FROM "payment_allocations" AS allocation
    WHERE allocation."transactionId" = transaction."id"
  );

DELETE FROM "partner_bank_accounts"
WHERE regexp_replace("accountNumber", '[[:space:]-]', '', 'g') IN (
  '840000000000162021',
  '840162021'
);

DELETE FROM "supplier_bank_accounts"
WHERE regexp_replace("accountNumber", '[[:space:]-]', '', 'g') IN (
  '840000000000162021',
  '840162021'
);
