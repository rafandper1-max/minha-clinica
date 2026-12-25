-- CreateEnum
CREATE TYPE "SignerRole" AS ENUM ('PACIENTE', 'RESPONSAVEL');

-- CreateEnum
CREATE TYPE "RecordingStatus" AS ENUM ('GRAVANDO', 'GERANDO', 'FALHOU', 'RASCUNHO', 'CONCLUIDA', 'DESCARTADA');

-- AlterTable
ALTER TABLE "ClinicalNote" ADD COLUMN     "aiAssisted" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "RecordingConsent" (
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "granted" BOOLEAN NOT NULL,
    "fono" BOOLEAN NOT NULL DEFAULT false,
    "psico" BOOLEAN NOT NULL DEFAULT false,
    "signerName" TEXT NOT NULL,
    "signerRole" "SignerRole" NOT NULL,
    "signedOn" DATE NOT NULL,
    "termVersion" INTEGER NOT NULL,
    "termText" TEXT NOT NULL,
    "collectedBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),
    "revokedBy" TEXT,

    CONSTRAINT "RecordingConsent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SessionRecording" (
    "id" TEXT NOT NULL,
    "appointmentId" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "professionalId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "consentId" TEXT NOT NULL,
    "status" "RecordingStatus" NOT NULL DEFAULT 'GRAVANDO',
    "simulated" BOOLEAN NOT NULL DEFAULT false,
    "seconds" INTEGER NOT NULL DEFAULT 0,
    "noteId" TEXT,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SessionRecording_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RecordingSegment" (
    "id" TEXT NOT NULL,
    "recordingId" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RecordingSegment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RecordingConsent_patientId_createdAt_idx" ON "RecordingConsent"("patientId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "SessionRecording_appointmentId_key" ON "SessionRecording"("appointmentId");

-- CreateIndex
CREATE INDEX "SessionRecording_patientId_idx" ON "SessionRecording"("patientId");

-- CreateIndex
CREATE INDEX "SessionRecording_createdAt_idx" ON "SessionRecording"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "RecordingSegment_recordingId_seq_key" ON "RecordingSegment"("recordingId", "seq");

-- AddForeignKey
ALTER TABLE "RecordingConsent" ADD CONSTRAINT "RecordingConsent_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SessionRecording" ADD CONSTRAINT "SessionRecording_appointmentId_fkey" FOREIGN KEY ("appointmentId") REFERENCES "Appointment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SessionRecording" ADD CONSTRAINT "SessionRecording_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SessionRecording" ADD CONSTRAINT "SessionRecording_consentId_fkey" FOREIGN KEY ("consentId") REFERENCES "RecordingConsent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecordingSegment" ADD CONSTRAINT "RecordingSegment_recordingId_fkey" FOREIGN KEY ("recordingId") REFERENCES "SessionRecording"("id") ON DELETE CASCADE ON UPDATE CASCADE;

