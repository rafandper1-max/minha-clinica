"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { requireUser } from "@/lib/auth";
import { getClient } from "@/lib/branding";
import { todaySP } from "@/lib/format";
import { fillTerm, isMinor } from "@/lib/recording/policy";
import { canManageConsent, revokeConsent } from "@/lib/recording/service";
import { getRecordingSettings, missingRecordingConfig, RecordingSchema, saveRecordingSettings } from "@/lib/recording/settings";

type Result = { ok: boolean; message: string } | null;

export async function saveRecordingConfig(_prev: Result, form: FormData): Promise<Result> {
  const user = await requireUser("setup:write");
  const old = await getRecordingSettings();
  const term = String(form.get("term") ?? "").replaceAll("\r\n", "\n").trim();
  const changed = term !== old.term;
  const parsed = RecordingSchema.safeParse({
    mode: form.get("mode"),
    fono: form.get("fono") === "1",
    psico: form.get("psico") === "1",
    monthlyMinutes: Number(form.get("monthlyMinutes")),
    termApproved: form.get("termApproved") === "1",
    term,
    // Termos já assinados guardam a versão e o texto que o paciente viu
    termVersion: old.termVersion + (changed ? 1 : 0),
  });
  if (!parsed.success) return { ok: false, message: "Confira o limite de minutos (número inteiro) e o texto do termo (mínimo 200 caracteres)." };
  const s = parsed.data;
  if (s.mode !== "desligado" && !s.fono && !s.psico) return { ok: false, message: "Escolha pelo menos uma área." };
  if (s.mode === "ligado") {
    const missing = missingRecordingConfig();
    if (missing.length) return { ok: false, message: `Ainda não dá para ligar. Faltam no servidor: ${missing.join(", ")}.` };
    if (!s.termApproved) return { ok: false, message: "Para ligar, confirme que o advogado revisou o termo." };
  }
  await saveRecordingSettings(s);
  await audit(user.id, "editar", "Setting", "gravacao.ia", { modo: s.mode, fono: s.fono, psicologia: s.psico, minutos: s.monthlyMinutes, termoRevisado: s.termApproved, versaoTermo: s.termVersion });
  revalidatePath("/configuracoes");
  return { ok: true, message: changed ? `Salvo. O termo agora é a versão ${s.termVersion}.` : "Salvo." };
}

const ConsentSchema = z.object({
  patientId: z.string().min(1),
  granted: z.enum(["sim", "nao"]),
  signerName: z.string().trim().min(3).max(120),
  signerRole: z.enum(["PACIENTE", "RESPONSAVEL"]),
  signedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  fono: z.literal("1").optional(),
  psico: z.literal("1").optional(),
  filed: z.literal("1").optional(),
});

/** Registra a decisão do paciente sobre a gravação. O papel assinado fica arquivado na clínica. */
export async function saveRecordingConsent(_prev: Result, form: FormData): Promise<Result> {
  const user = await requireUser("patients:read");
  const parsed = ConsentSchema.safeParse(Object.fromEntries([...form.entries()].filter(([, v]) => typeof v === "string" && v !== "")));
  if (!parsed.success) return { ok: false, message: "Informe a decisão, o nome de quem assinou e a data." };
  const d = parsed.data;
  if (!(await canManageConsent(user, d.patientId))) return { ok: false, message: "Você não pode registrar o termo deste paciente." };
  const granted = d.granted === "sim";
  if (d.signedOn > todaySP()) return { ok: false, message: "A data da assinatura não pode ser futura." };
  if (granted && !d.fono && !d.psico) return { ok: false, message: "Marque as áreas autorizadas no termo." };
  if (granted && !d.filed) return { ok: false, message: "Confirme que o termo assinado está arquivado." };
  const patient = await db.patient.findUniqueOrThrow({ where: { id: d.patientId }, select: { name: true, birthDate: true } });
  if (granted && d.signerRole === "PACIENTE" && isMinor(patient.birthDate, todaySP())) return { ok: false, message: "O paciente é menor de 18 anos: quem assina é o responsável legal." };
  const s = await getRecordingSettings();
  // A autorização anterior deixa de valer; o texto ainda guardado dela é apagado se a decisão nova for recusa
  const old = await db.recordingConsent.findFirst({ where: { patientId: d.patientId, granted: true, revokedAt: null }, orderBy: { createdAt: "desc" } });
  if (!granted && old) await revokeConsent(user, old.id);
  const c = await db.recordingConsent.create({
    data: {
      patientId: d.patientId, granted, fono: granted && !!d.fono, psico: granted && !!d.psico, signerName: d.signerName, signerRole: d.signerRole,
      signedOn: new Date(`${d.signedOn}T00:00:00Z`), termVersion: s.termVersion, termText: fillTerm(s.term, { paciente: patient.name, clinica: getClient().nome }), collectedBy: user.name,
    },
  });
  await audit(user.id, granted ? "registrar_termo_gravacao" : "recusar_termo_gravacao", "RecordingConsent", c.id, { paciente: d.patientId, fono: c.fono, psicologia: c.psico, versaoTermo: c.termVersion });
  revalidatePath(`/pacientes/${d.patientId}`);
  return { ok: true, message: granted ? "Autorização registrada." : "Recusa registrada. As sessões não serão gravadas." };
}

export async function revokeRecordingConsent(form: FormData) {
  const user = await requireUser("patients:read");
  const c = await db.recordingConsent.findUnique({ where: { id: String(form.get("id") ?? "") } });
  if (!c || !(await canManageConsent(user, c.patientId))) return;
  await revokeConsent(user, c.id);
  revalidatePath(`/pacientes/${c.patientId}`);
}
