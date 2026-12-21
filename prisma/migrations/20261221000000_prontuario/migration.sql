-- CreateEnum
CREATE TYPE "ClinicalNoteKind" AS ENUM ('EVOLUCAO', 'AVALIACAO', 'ANAMNESE', 'DEVOLUTIVA', 'ALTA');

-- CreateTable
CREATE TABLE "ClinicalNote" (
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "professionalId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "appointmentId" TEXT,
    "date" DATE NOT NULL,
    "kind" "ClinicalNoteKind" NOT NULL DEFAULT 'EVOLUCAO',
    "content" TEXT NOT NULL,
    "diagnosis" TEXT,
    "cid" TEXT,
    "plan" TEXT,
    "confidential" BOOLEAN NOT NULL DEFAULT false,
    "signedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ClinicalNote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClinicalAddendum" (
    "id" TEXT NOT NULL,
    "noteId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClinicalAddendum_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ClinicalNote_appointmentId_key" ON "ClinicalNote"("appointmentId");

-- CreateIndex
CREATE INDEX "ClinicalNote_patientId_date_idx" ON "ClinicalNote"("patientId", "date");

-- CreateIndex
CREATE INDEX "ClinicalNote_professionalId_date_idx" ON "ClinicalNote"("professionalId", "date");

-- CreateIndex
CREATE INDEX "ClinicalAddendum_noteId_idx" ON "ClinicalAddendum"("noteId");

-- AddForeignKey
ALTER TABLE "ClinicalNote" ADD CONSTRAINT "ClinicalNote_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicalNote" ADD CONSTRAINT "ClinicalNote_professionalId_fkey" FOREIGN KEY ("professionalId") REFERENCES "Professional"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicalNote" ADD CONSTRAINT "ClinicalNote_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicalNote" ADD CONSTRAINT "ClinicalNote_appointmentId_fkey" FOREIGN KEY ("appointmentId") REFERENCES "Appointment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicalAddendum" ADD CONSTRAINT "ClinicalAddendum_noteId_fkey" FOREIGN KEY ("noteId") REFERENCES "ClinicalNote"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicalAddendum" ADD CONSTRAINT "ClinicalAddendum_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Prontuário: registro assinado é imutável (correção só por adendo) e adendos são somente inclusão.
-- Única exceção: a limpeza dos dados fictícios (npm run demo:limpar), que liga a variável abaixo na transação.
CREATE OR REPLACE FUNCTION clinical_note_guard() RETURNS trigger AS $$
BEGIN
  IF current_setting('minha_clinica.limpeza_demo', true) = 'sim' THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF TG_OP = 'DELETE' THEN
    IF OLD."signedAt" IS NOT NULL THEN
      RAISE EXCEPTION 'Registro clínico assinado não pode ser apagado';
    END IF;
    RETURN OLD;
  END IF;
  IF OLD."signedAt" IS NOT NULL THEN
    RAISE EXCEPTION 'Registro clínico assinado não pode ser alterado: use um adendo';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "ClinicalNote_signedImmutable"
  BEFORE UPDATE OR DELETE ON "ClinicalNote"
  FOR EACH ROW EXECUTE FUNCTION clinical_note_guard();

CREATE OR REPLACE FUNCTION clinical_addendum_immutable() RETURNS trigger AS $$
BEGIN
  IF current_setting('minha_clinica.limpeza_demo', true) = 'sim' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'Adendo do prontuário é somente inclusão';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "ClinicalAddendum_noUpdateDelete"
  BEFORE UPDATE OR DELETE ON "ClinicalAddendum"
  FOR EACH ROW EXECUTE FUNCTION clinical_addendum_immutable();
