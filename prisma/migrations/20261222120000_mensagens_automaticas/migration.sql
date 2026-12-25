-- Mensagens automáticas de WhatsApp (API oficial da Meta), respostas recebidas e prioridade na lista de espera
-- CreateEnum
CREATE TYPE "MessageKind" AS ENUM ('CONFIRMACAO_48H', 'CONFIRMACAO_24H', 'CONFIRMACAO_DIA', 'CHEGADA');

-- CreateEnum
CREATE TYPE "MessageStatus" AS ENUM ('SIMULADA', 'PENDENTE', 'ENVIANDO', 'ENVIADA', 'ENTREGUE', 'LIDA', 'FALHOU', 'DESCARTADA');

-- CreateEnum
CREATE TYPE "InboundIntent" AS ENUM ('CONFIRMOU', 'REMARCAR', 'CANCELAR', 'SAIR', 'OUTRO');

-- AlterTable
ALTER TABLE "Patient" ADD COLUMN     "autoMessagesOffAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Professional" ADD COLUMN IF NOT EXISTS "phone" TEXT;

-- AlterTable
ALTER TABLE "WaitlistEntry" ADD COLUMN     "priority" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "MessageJob" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "kind" "MessageKind" NOT NULL,
    "appointmentId" TEXT NOT NULL,
    "to" TEXT NOT NULL,
    "toName" TEXT,
    "preview" TEXT NOT NULL,
    "status" "MessageStatus" NOT NULL DEFAULT 'PENDENTE',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "providerId" TEXT,
    "error" TEXT,
    "sentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MessageJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InboundMessage" (
    "id" TEXT NOT NULL,
    "providerId" TEXT NOT NULL,
    "from" TEXT NOT NULL,
    "patientId" TEXT,
    "appointmentId" TEXT,
    "text" TEXT NOT NULL,
    "intent" "InboundIntent" NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "handledAt" TIMESTAMP(3),
    "handledBy" TEXT,

    CONSTRAINT "InboundMessage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "MessageJob_key_key" ON "MessageJob"("key");

-- CreateIndex
CREATE UNIQUE INDEX "MessageJob_providerId_key" ON "MessageJob"("providerId");

-- CreateIndex
CREATE INDEX "MessageJob_status_nextAttemptAt_idx" ON "MessageJob"("status", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "MessageJob_appointmentId_idx" ON "MessageJob"("appointmentId");

-- CreateIndex
CREATE UNIQUE INDEX "InboundMessage_providerId_key" ON "InboundMessage"("providerId");

-- CreateIndex
CREATE INDEX "InboundMessage_handledAt_receivedAt_idx" ON "InboundMessage"("handledAt", "receivedAt");

-- AddForeignKey
ALTER TABLE "MessageJob" ADD CONSTRAINT "MessageJob_appointmentId_fkey" FOREIGN KEY ("appointmentId") REFERENCES "Appointment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InboundMessage" ADD CONSTRAINT "InboundMessage_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE SET NULL ON UPDATE CASCADE;

