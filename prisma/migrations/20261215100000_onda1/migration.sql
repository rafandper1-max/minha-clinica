-- CreateEnum
CREATE TYPE "PatientReply" AS ENUM ('CONFIRMOU', 'REMARCAR');

-- AlterTable
ALTER TABLE "Appointment" ADD COLUMN     "patientReply" "PatientReply",
ADD COLUMN     "patientReplyAt" TIMESTAMP(3),
ADD COLUMN     "replyHandledAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "CashEntry" ADD COLUMN     "appointmentId" TEXT,
ADD COLUMN     "payerCpf" TEXT,
ADD COLUMN     "payerName" TEXT,
ADD COLUMN     "receiptNo" SERIAL NOT NULL;

-- AlterTable
ALTER TABLE "SessionPackage" ADD COLUMN     "renewalNotifiedAt" TIMESTAMP(3),
ADD COLUMN     "renewalNotifiedBy" TEXT;

-- CreateTable
CREATE TABLE "CashClosing" (
    "id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "totals" JSONB NOT NULL,
    "countedCents" INTEGER,
    "notes" TEXT,
    "closedById" TEXT NOT NULL,
    "closedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CashClosing_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CashClosing_date_key" ON "CashClosing"("date");

-- CreateIndex
CREATE UNIQUE INDEX "CashEntry_receiptNo_key" ON "CashEntry"("receiptNo");

-- CreateIndex
CREATE INDEX "CashEntry_appointmentId_idx" ON "CashEntry"("appointmentId");

-- AddForeignKey
ALTER TABLE "CashEntry" ADD CONSTRAINT "CashEntry_appointmentId_fkey" FOREIGN KEY ("appointmentId") REFERENCES "Appointment"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Modelos padrão de WhatsApp passam a levar o link de confirmação (só onde o texto não foi personalizado)
UPDATE "MessageTemplate" SET "body" = $$Olá, {primeiro_nome}! Aqui é do {clinica}. Seu atendimento de {servico} com {profissional} está marcado para {dia_semana}, {data}, às {hora}. Confirme sua presença ou peça para remarcar por este link: {link_confirmacao} Obrigado!$$, "updatedAt" = NOW() WHERE "key" = $$confirmacao$$ AND "body" = $$Olá, {primeiro_nome}! Aqui é do {clinica}. Seu atendimento de {servico} com {profissional} está marcado para {dia_semana}, {data}, às {hora}. Pode confirmar sua presença respondendo SIM? Obrigado!$$;
UPDATE "MessageTemplate" SET "body" = $$Olá, {primeiro_nome}! Passando para lembrar do seu atendimento de {dia_semana}, {data}, às {hora}, com {profissional} ({servico}). Confirme ou peça para remarcar com um toque: {link_confirmacao} {clinica}$$, "updatedAt" = NOW() WHERE "key" = $$lembrete$$ AND "body" = $$Olá, {primeiro_nome}! Passando para lembrar do seu atendimento de {dia_semana}, {data}, às {hora}, com {profissional} ({servico}). Se precisar remarcar, é só responder esta mensagem. {clinica}$$;
