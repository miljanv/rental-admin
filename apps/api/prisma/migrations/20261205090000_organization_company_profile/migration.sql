-- Each organization enters the identity printed on its documents (it was hardcoded before).
ALTER TABLE "organizations" ADD COLUMN "legalName" TEXT;
ALTER TABLE "organizations" ADD COLUMN "fullLegalName" TEXT;
ALTER TABLE "organizations" ADD COLUMN "postalCode" TEXT;
ALTER TABLE "organizations" ADD COLUMN "city" TEXT;
ALTER TABLE "organizations" ADD COLUMN "municipality" TEXT;
ALTER TABLE "organizations" ADD COLUMN "phone" TEXT;
ALTER TABLE "organizations" ADD COLUMN "email" TEXT;
ALTER TABLE "organizations" ADD COLUMN "directorName" TEXT;
ALTER TABLE "organizations" ADD COLUMN "directorTitle" TEXT;
ALTER TABLE "organizations" ADD COLUMN "activity" TEXT;
ALTER TABLE "organizations" ADD COLUMN "stampFileId" TEXT;

-- The original firm keeps the identity its documents used until now. Only blanks are filled,
-- so anything already entered by hand stays. Its stamp is uploaded again in Podešavanja.
UPDATE "organizations"
SET
  "legalName" = 'RENTAL TRAVEL DOO',
  "fullLegalName" = 'ПРИВРЕДНО ДРУШТВО ЗА САОБРАЋАЈ И УСЛУГЕ РЕНТАЛ ТРАВЕЛ ДОО НОВИ САД',
  "address" = COALESCE("address", 'Mornarska 57/1/5'),
  "postalCode" = '21000',
  "city" = 'Novi Sad',
  "municipality" = 'Novi Sad',
  "taxId" = COALESCE("taxId", '114113688'),
  "registrationNumber" = COALESCE("registrationNumber", '21973181'),
  "phone" = '00381 69 20 84 860',
  "email" = 'rentaltraveldoo@gmail.com',
  "directorName" = 'Stefan Duraković',
  "directorTitle" = 'direktor',
  "activity" = 'Prevoz putnika'
WHERE "id" = 'cmseedorg0000000000000001' AND "legalName" IS NULL;
