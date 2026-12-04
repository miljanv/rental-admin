-- A mechanic who does not drive is kept with name, address and phone only.
-- Existing rows keep their values; nothing is removed.
ALTER TABLE "drivers" ALTER COLUMN "jmbg" DROP NOT NULL;
ALTER TABLE "drivers" ALTER COLUMN "dateOfBirth" DROP NOT NULL;
