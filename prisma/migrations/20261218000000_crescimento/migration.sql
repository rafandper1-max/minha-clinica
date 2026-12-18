-- CreateEnum
CREATE TYPE "WaitlistStatus" AS ENUM ('AGUARDANDO', 'ENCAIXADO', 'DESISTIU');

-- AlterTable
ALTER TABLE "Appointment" ADD COLUMN     "npsAt" TIMESTAMP(3),
ADD COLUMN     "npsComment" TEXT,
ADD COLUMN     "npsScore" INTEGER,
ADD COLUMN     "surveySentAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Patient" ADD COLUMN     "outreachAt" TIMESTAMP(3),
ADD COLUMN     "outreachBy" TEXT,
ADD COLUMN     "outreachKind" TEXT,
ADD COLUMN     "source" TEXT;

-- AlterTable
ALTER TABLE "Service" ADD COLUMN     "nbsCode" TEXT;

-- CreateTable
CREATE TABLE "WaitlistEntry" (
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "professionalId" TEXT,
    "serviceId" TEXT,
    "periods" TEXT[],
    "weekdays" INTEGER[],
    "notes" TEXT,
    "status" "WaitlistStatus" NOT NULL DEFAULT 'AGUARDANDO',
    "offeredAt" TIMESTAMP(3),
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),

    CONSTRAINT "WaitlistEntry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "WaitlistEntry_status_idx" ON "WaitlistEntry"("status");

-- AddForeignKey
ALTER TABLE "WaitlistEntry" ADD CONSTRAINT "WaitlistEntry_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WaitlistEntry" ADD CONSTRAINT "WaitlistEntry_professionalId_fkey" FOREIGN KEY ("professionalId") REFERENCES "Professional"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WaitlistEntry" ADD CONSTRAINT "WaitlistEntry_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "Service"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Nota da pesquisa de satisfação sempre de 0 a 10
ALTER TABLE "Appointment" ADD CONSTRAINT "Appointment_npsScore_range" CHECK ("npsScore" IS NULL OR ("npsScore" BETWEEN 0 AND 10));
