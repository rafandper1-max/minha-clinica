-- CreateEnum
CREATE TYPE "ServiceKind" AS ENUM ('CONSULTA', 'AVALIACAO', 'SESSAO', 'EXAME', 'PRODUTO', 'OUTRO');

-- CreateEnum
CREATE TYPE "PackageOrigin" AS ENUM ('PARTICULAR', 'CONVENIO', 'CORTESIA');

-- CreateEnum
CREATE TYPE "PackageStatus" AS ENUM ('ATIVO', 'CANCELADO');

-- CreateEnum
CREATE TYPE "PayModel" AS ENUM ('NENHUM', 'POR_HORA', 'POR_ATENDIMENTO', 'PERCENTUAL');

-- CreateEnum
CREATE TYPE "PayoutStatus" AS ENUM ('PREVISTO', 'APROVADO', 'PAGO', 'CANCELADO');

-- CreateEnum
CREATE TYPE "CashType" AS ENUM ('ENTRADA', 'SAIDA');

-- CreateEnum
CREATE TYPE "CashStatus" AS ENUM ('PREVISTO', 'REALIZADO', 'CANCELADO');

-- AlterTable
ALTER TABLE "Appointment" ADD COLUMN     "packageId" TEXT,
ADD COLUMN     "payoutId" TEXT,
ADD COLUMN     "seriesId" TEXT;

-- AlterTable
ALTER TABLE "Professional" ADD COLUMN     "payModel" "PayModel" NOT NULL DEFAULT 'NENHUM',
ADD COLUMN     "payNoShow" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "payNotes" TEXT,
ADD COLUMN     "payPercent" DOUBLE PRECISION,
ADD COLUMN     "payRateCents" INTEGER,
ADD COLUMN     "pixKey" TEXT;

-- AlterTable
ALTER TABLE "Service" ADD COLUMN     "description" TEXT,
ADD COLUMN     "kind" "ServiceKind" NOT NULL DEFAULT 'SESSAO';

-- CreateTable
CREATE TABLE "PackagePlan" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "serviceId" TEXT NOT NULL,
    "sessions" INTEGER NOT NULL,
    "priceCents" INTEGER NOT NULL,
    "validityDays" INTEGER,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "PackagePlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SessionPackage" (
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "serviceId" TEXT NOT NULL,
    "planId" TEXT,
    "professionalId" TEXT,
    "origin" "PackageOrigin" NOT NULL DEFAULT 'PARTICULAR',
    "insuranceId" TEXT,
    "authorization" TEXT,
    "sessionsTotal" INTEGER NOT NULL,
    "priceCents" INTEGER NOT NULL DEFAULT 0,
    "startsOn" DATE NOT NULL,
    "expiresOn" DATE,
    "noShowConsumes" BOOLEAN NOT NULL DEFAULT true,
    "status" "PackageStatus" NOT NULL DEFAULT 'ATIVO',
    "notes" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SessionPackage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkLog" (
    "id" TEXT NOT NULL,
    "professionalId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "minutes" INTEGER NOT NULL,
    "description" TEXT NOT NULL,
    "payoutId" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WorkLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProfessionalPayout" (
    "id" TEXT NOT NULL,
    "professionalId" TEXT NOT NULL,
    "periodStart" DATE NOT NULL,
    "periodEnd" DATE NOT NULL,
    "payModel" "PayModel" NOT NULL,
    "rateCents" INTEGER,
    "percent" DOUBLE PRECISION,
    "appointmentCount" INTEGER NOT NULL,
    "minutes" INTEGER NOT NULL,
    "grossCents" INTEGER NOT NULL,
    "adjustmentCents" INTEGER NOT NULL DEFAULT 0,
    "totalCents" INTEGER NOT NULL,
    "dueDate" DATE NOT NULL,
    "status" "PayoutStatus" NOT NULL DEFAULT 'PREVISTO',
    "notes" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "paidById" TEXT,
    "paidAt" TIMESTAMP(3),

    CONSTRAINT "ProfessionalPayout_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CashEntry" (
    "id" TEXT NOT NULL,
    "type" "CashType" NOT NULL,
    "category" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "dueDate" DATE NOT NULL,
    "status" "CashStatus" NOT NULL DEFAULT 'PREVISTO',
    "paidAt" DATE,
    "method" TEXT,
    "patientId" TEXT,
    "professionalId" TEXT,
    "packageId" TEXT,
    "payoutId" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CashEntry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SessionPackage_patientId_idx" ON "SessionPackage"("patientId");

-- CreateIndex
CREATE UNIQUE INDEX "CashEntry_payoutId_key" ON "CashEntry"("payoutId");

-- CreateIndex
CREATE INDEX "CashEntry_dueDate_idx" ON "CashEntry"("dueDate");

-- CreateIndex
CREATE INDEX "Appointment_packageId_idx" ON "Appointment"("packageId");

-- CreateIndex
CREATE INDEX "Appointment_seriesId_idx" ON "Appointment"("seriesId");

-- AddForeignKey
ALTER TABLE "PackagePlan" ADD CONSTRAINT "PackagePlan_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "Service"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SessionPackage" ADD CONSTRAINT "SessionPackage_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SessionPackage" ADD CONSTRAINT "SessionPackage_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "Service"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SessionPackage" ADD CONSTRAINT "SessionPackage_planId_fkey" FOREIGN KEY ("planId") REFERENCES "PackagePlan"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SessionPackage" ADD CONSTRAINT "SessionPackage_professionalId_fkey" FOREIGN KEY ("professionalId") REFERENCES "Professional"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SessionPackage" ADD CONSTRAINT "SessionPackage_insuranceId_fkey" FOREIGN KEY ("insuranceId") REFERENCES "InsuranceProvider"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkLog" ADD CONSTRAINT "WorkLog_professionalId_fkey" FOREIGN KEY ("professionalId") REFERENCES "Professional"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkLog" ADD CONSTRAINT "WorkLog_payoutId_fkey" FOREIGN KEY ("payoutId") REFERENCES "ProfessionalPayout"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProfessionalPayout" ADD CONSTRAINT "ProfessionalPayout_professionalId_fkey" FOREIGN KEY ("professionalId") REFERENCES "Professional"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashEntry" ADD CONSTRAINT "CashEntry_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashEntry" ADD CONSTRAINT "CashEntry_professionalId_fkey" FOREIGN KEY ("professionalId") REFERENCES "Professional"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashEntry" ADD CONSTRAINT "CashEntry_packageId_fkey" FOREIGN KEY ("packageId") REFERENCES "SessionPackage"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashEntry" ADD CONSTRAINT "CashEntry_payoutId_fkey" FOREIGN KEY ("payoutId") REFERENCES "ProfessionalPayout"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Appointment" ADD CONSTRAINT "Appointment_packageId_fkey" FOREIGN KEY ("packageId") REFERENCES "SessionPackage"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Appointment" ADD CONSTRAINT "Appointment_payoutId_fkey" FOREIGN KEY ("payoutId") REFERENCES "ProfessionalPayout"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Classifica os serviços já cadastrados pelo nome (pode ser ajustado depois em Configurações)
UPDATE "Service" SET "kind" = CASE
  WHEN "name" ILIKE 'avalia%' THEN 'AVALIACAO'::"ServiceKind"
  WHEN "name" ILIKE 'consulta%' THEN 'CONSULTA'::"ServiceKind"
  WHEN "name" ILIKE '%audiometria%' OR "name" ILIKE 'exame%' OR "name" ILIKE '%processamento auditivo%'
    OR "name" ILIKE '%imitanciometria%' OR "name" ILIKE '%BERA%' OR "name" ILIKE '%emiss%otoac%' THEN 'EXAME'::"ServiceKind"
  ELSE 'SESSAO'::"ServiceKind" END;

-- Saldos e valores nunca negativos
ALTER TABLE "SessionPackage" ADD CONSTRAINT "SessionPackage_sessions_positive" CHECK ("sessionsTotal" > 0 AND "priceCents" >= 0);
ALTER TABLE "CashEntry" ADD CONSTRAINT "CashEntry_amount_positive" CHECK ("amountCents" > 0);
ALTER TABLE "WorkLog" ADD CONSTRAINT "WorkLog_minutes_positive" CHECK ("minutes" > 0);
