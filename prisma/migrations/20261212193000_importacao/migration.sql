-- AlterTable
ALTER TABLE "Patient" ADD COLUMN     "legacyCode" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Patient_legacyCode_key" ON "Patient"("legacyCode");

