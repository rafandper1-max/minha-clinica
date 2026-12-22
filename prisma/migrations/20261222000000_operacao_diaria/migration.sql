-- CreateEnum
CREATE TYPE "ConfirmationOrigin" AS ENUM ('WHATSAPP_AUTOMATICO', 'LINK_PACIENTE', 'SECRETARIA', 'PROFISSIONAL', 'ATENDIMENTO_ELETRONICO', 'IA', 'OUTRO');

-- AlterTable
ALTER TABLE "Appointment" ADD COLUMN     "confirmationOrigin" "ConfirmationOrigin",
ADD COLUMN     "confirmedAt" TIMESTAMP(3),
ADD COLUMN     "confirmedById" TEXT,
ADD COLUMN     "overbookReason" TEXT,
ADD COLUMN     "overbooked" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "overbookedBy" TEXT;

-- AlterTable
ALTER TABLE "Patient" ADD COLUMN     "incomplete" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
-- IF NOT EXISTS: a migração do WhatsApp automático cria a mesma coluna; a ordem entre as duas não importa
ALTER TABLE "Professional" ADD COLUMN IF NOT EXISTS "phone" TEXT;

-- AlterTable
ALTER TABLE "Service" ADD COLUMN     "roomIds" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "arrivalSound" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "WorkingHour" (
    "id" TEXT NOT NULL,
    "professionalId" TEXT NOT NULL,
    "weekday" INTEGER NOT NULL,
    "startMin" INTEGER NOT NULL,
    "endMin" INTEGER NOT NULL,

    CONSTRAINT "WorkingHour_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ScheduleBlock" (
    "id" TEXT NOT NULL,
    "professionalId" TEXT,
    "roomId" TEXT,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "reason" TEXT NOT NULL,
    "seriesId" TEXT,
    "createdById" TEXT,
    "createdByName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedByName" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "removedAt" TIMESTAMP(3),
    "removedByName" TEXT,

    CONSTRAINT "ScheduleBlock_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InsurancePrice" (
    "id" TEXT NOT NULL,
    "insuranceId" TEXT NOT NULL,
    "serviceId" TEXT NOT NULL,
    "priceCents" INTEGER NOT NULL,
    "durationMin" INTEGER,
    "procedureCode" TEXT,
    "requiresAuthorization" BOOLEAN,
    "maxSessions" INTEGER,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InsurancePrice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InsuranceContract" (
    "insuranceId" TEXT NOT NULL,
    "requiresGuide" BOOLEAN NOT NULL DEFAULT false,
    "requiresAuthorization" BOOLEAN NOT NULL DEFAULT false,
    "requiresCard" BOOLEAN NOT NULL DEFAULT true,
    "authorizationValidityDays" INTEGER,
    "billingDeadlineDays" INTEGER,
    "paymentTermDays" INTEGER,
    "requiredDocuments" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "notes" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InsuranceContract_pkey" PRIMARY KEY ("insuranceId")
);

-- CreateIndex
CREATE INDEX "WorkingHour_professionalId_idx" ON "WorkingHour"("professionalId");

-- CreateIndex
CREATE INDEX "ScheduleBlock_startsAt_idx" ON "ScheduleBlock"("startsAt");

-- CreateIndex
CREATE INDEX "ScheduleBlock_seriesId_idx" ON "ScheduleBlock"("seriesId");

-- CreateIndex
CREATE UNIQUE INDEX "InsurancePrice_insuranceId_serviceId_key" ON "InsurancePrice"("insuranceId", "serviceId");

-- AddForeignKey
ALTER TABLE "WorkingHour" ADD CONSTRAINT "WorkingHour_professionalId_fkey" FOREIGN KEY ("professionalId") REFERENCES "Professional"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScheduleBlock" ADD CONSTRAINT "ScheduleBlock_professionalId_fkey" FOREIGN KEY ("professionalId") REFERENCES "Professional"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScheduleBlock" ADD CONSTRAINT "ScheduleBlock_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InsurancePrice" ADD CONSTRAINT "InsurancePrice_insuranceId_fkey" FOREIGN KEY ("insuranceId") REFERENCES "InsuranceProvider"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InsurancePrice" ADD CONSTRAINT "InsurancePrice_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "Service"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InsuranceContract" ADD CONSTRAINT "InsuranceContract_insuranceId_fkey" FOREIGN KEY ("insuranceId") REFERENCES "InsuranceProvider"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Appointment" ADD CONSTRAINT "Appointment_confirmedById_fkey" FOREIGN KEY ("confirmedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Encaixe autorizado (overbooked) pode ficar por cima de outro horário; todos os demais continuam protegidos
ALTER TABLE "Appointment" DROP CONSTRAINT "Appointment_noRoomOverlap";
ALTER TABLE "Appointment"
  ADD CONSTRAINT "Appointment_noRoomOverlap" EXCLUDE USING gist (
    "roomId" WITH =,
    tsrange("startsAt", "endsAt") WITH &&
  ) WHERE ("status" NOT IN ('CANCELADO', 'REAGENDADO') AND NOT "overbooked");

ALTER TABLE "Appointment" DROP CONSTRAINT "Appointment_noProfessionalOverlap";
ALTER TABLE "Appointment"
  ADD CONSTRAINT "Appointment_noProfessionalOverlap" EXCLUDE USING gist (
    "professionalId" WITH =,
    tsrange("startsAt", "endsAt") WITH &&
  ) WHERE ("status" NOT IN ('CANCELADO', 'REAGENDADO') AND NOT "overbooked");

-- Encaixe por cima de outro horário sempre tem quem autorizou
ALTER TABLE "Appointment" ADD CONSTRAINT "Appointment_overbooked_authorized" CHECK (NOT "overbooked" OR "overbookedBy" IS NOT NULL);

ALTER TABLE "ScheduleBlock" ADD CONSTRAINT "ScheduleBlock_period" CHECK ("endsAt" > "startsAt");
ALTER TABLE "WorkingHour" ADD CONSTRAINT "WorkingHour_period" CHECK ("weekday" BETWEEN 0 AND 6 AND "startMin" >= 0 AND "endMin" <= 1440 AND "endMin" > "startMin");

-- Quem já confirmou pelo link antes desta versão: aproveita a data da resposta
UPDATE "Appointment" SET "confirmedAt" = "patientReplyAt", "confirmationOrigin" = 'LINK_PACIENTE'
  WHERE "patientReply" = 'CONFIRMOU' AND "patientReplyAt" IS NOT NULL AND "status" IN ('CONFIRMADO', 'REALIZADO', 'FALTOU');
