-- CreateEnum
CREATE TYPE "BatchStatus" AS ENUM ('ABERTO', 'ENVIADO', 'CANCELADO');

-- CreateEnum
CREATE TYPE "GlosaStatus" AS ENUM ('IDENTIFICADA', 'EM_RECURSO', 'ACEITA');

-- AlterTable
ALTER TABLE "CashEntry" ADD COLUMN     "batchId" TEXT;

-- CreateTable
CREATE TABLE "BillingCheck" (
    "appointmentId" TEXT NOT NULL,
    "guideNumber" TEXT,
    "authorizationNumber" TEXT,
    "authorizedOn" DATE,
    "authorizedUntil" DATE,
    "documents" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "billedCents" INTEGER,
    "reviewedCodes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "reviewNote" TEXT,
    "reviewedByName" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BillingCheck_pkey" PRIMARY KEY ("appointmentId")
);

-- CreateTable
CREATE TABLE "InsuranceBatch" (
    "id" TEXT NOT NULL,
    "number" SERIAL NOT NULL,
    "insuranceId" TEXT NOT NULL,
    "status" "BatchStatus" NOT NULL DEFAULT 'ABERTO',
    "sentAt" DATE,
    "dueDate" DATE,
    "protocol" TEXT,
    "notes" TEXT,
    "createdByName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InsuranceBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InsuranceClaim" (
    "id" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "appointmentId" TEXT NOT NULL,
    "contractedCents" INTEGER NOT NULL,
    "billedCents" INTEGER NOT NULL,
    "procedureCode" TEXT,
    "guideNumber" TEXT,
    "authorizationNumber" TEXT,
    "removedAt" TIMESTAMP(3),
    "glosaCents" INTEGER NOT NULL DEFAULT 0,
    "glosaReason" TEXT,
    "glosaStatus" "GlosaStatus",
    "glosaNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InsuranceClaim_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InsuranceReceipt" (
    "id" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "receivedAt" DATE NOT NULL,
    "totalCents" INTEGER NOT NULL,
    "method" TEXT,
    "reference" TEXT,
    "cashEntryId" TEXT,
    "createdByName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "canceledAt" TIMESTAMP(3),
    "canceledByName" TEXT,

    CONSTRAINT "InsuranceReceipt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClaimPayment" (
    "id" TEXT NOT NULL,
    "receiptId" TEXT NOT NULL,
    "claimId" TEXT NOT NULL,
    "paidCents" INTEGER NOT NULL,

    CONSTRAINT "ClaimPayment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "InsuranceBatch_number_key" ON "InsuranceBatch"("number");

-- CreateIndex
CREATE INDEX "InsuranceBatch_insuranceId_status_idx" ON "InsuranceBatch"("insuranceId", "status");

-- CreateIndex
CREATE INDEX "InsuranceClaim_batchId_idx" ON "InsuranceClaim"("batchId");

-- CreateIndex
CREATE INDEX "InsuranceClaim_appointmentId_idx" ON "InsuranceClaim"("appointmentId");

-- CreateIndex
CREATE UNIQUE INDEX "InsuranceReceipt_cashEntryId_key" ON "InsuranceReceipt"("cashEntryId");

-- CreateIndex
CREATE INDEX "InsuranceReceipt_batchId_idx" ON "InsuranceReceipt"("batchId");

-- CreateIndex
CREATE UNIQUE INDEX "ClaimPayment_receiptId_claimId_key" ON "ClaimPayment"("receiptId", "claimId");

-- AddForeignKey
ALTER TABLE "CashEntry" ADD CONSTRAINT "CashEntry_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "InsuranceBatch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillingCheck" ADD CONSTRAINT "BillingCheck_appointmentId_fkey" FOREIGN KEY ("appointmentId") REFERENCES "Appointment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InsuranceBatch" ADD CONSTRAINT "InsuranceBatch_insuranceId_fkey" FOREIGN KEY ("insuranceId") REFERENCES "InsuranceProvider"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InsuranceClaim" ADD CONSTRAINT "InsuranceClaim_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "InsuranceBatch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InsuranceClaim" ADD CONSTRAINT "InsuranceClaim_appointmentId_fkey" FOREIGN KEY ("appointmentId") REFERENCES "Appointment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InsuranceReceipt" ADD CONSTRAINT "InsuranceReceipt_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "InsuranceBatch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InsuranceReceipt" ADD CONSTRAINT "InsuranceReceipt_cashEntryId_fkey" FOREIGN KEY ("cashEntryId") REFERENCES "CashEntry"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClaimPayment" ADD CONSTRAINT "ClaimPayment_receiptId_fkey" FOREIGN KEY ("receiptId") REFERENCES "InsuranceReceipt"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClaimPayment" ADD CONSTRAINT "ClaimPayment_claimId_fkey" FOREIGN KEY ("claimId") REFERENCES "InsuranceClaim"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Um atendimento só pode estar em um lote por vez (itens retirados ou de lote cancelado não contam)
CREATE UNIQUE INDEX "InsuranceClaim_active_appointment" ON "InsuranceClaim"("appointmentId") WHERE "removedAt" IS NULL;

ALTER TABLE "InsuranceClaim" ADD CONSTRAINT "InsuranceClaim_values" CHECK ("billedCents" > 0 AND "contractedCents" >= 0 AND "glosaCents" >= 0 AND "glosaCents" <= "billedCents");
ALTER TABLE "ClaimPayment" ADD CONSTRAINT "ClaimPayment_values" CHECK ("paidCents" >= 0);
