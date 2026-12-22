"use server";
/** Mensagens automáticas: ligar/desligar, fila de respostas da recepção e lista de quem não quer avisos. */
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { audit, changes } from "@/lib/audit";
import { requireUser } from "@/lib/auth";
import { parseHM } from "@/lib/calendar";
import { missingConfig, sendText } from "@/lib/messaging/cloud-api";
import { AutoSchema, getAutoSettings, saveAutoSettings } from "@/lib/messaging/settings";

export type MessagingResult = { ok: boolean; message: string } | null;

export async function saveAutoMessages(_prev: MessagingResult, form: FormData): Promise<MessagingResult> {
  const user = await requireUser("setup:write");
  const time = (name: string) => (/^\d{2}:\d{2}$/.test(String(form.get(name))) ? parseHM(String(form.get(name))) : -1);
  const parsed = AutoSchema.safeParse({
    mode: form.get("mode"), h48: form.has("h48"), h24: form.has("h24"), dia: form.has("dia"), chegada: form.has("chegada"),
    startMin: time("inicio"), endMin: time("fim"),
  });
  if (!parsed.success) return { ok: false, message: "Confira os horários: a janela de envio precisa ter pelo menos 1 hora." };
  const missing = missingConfig();
  if (parsed.data.mode === "ligado" && missing.length) return { ok: false, message: `Ainda não dá para ligar. Faltam no servidor: ${missing.join(", ")}.` };
  const before = await getAutoSettings();
  await saveAutoSettings(parsed.data);
  await audit(user.id, "editar", "Setting", "whatsapp.automatico", changes(before, parsed.data, ["mode", "h48", "h24", "dia", "chegada", "startMin", "endMin"]));
  revalidatePath("/configuracoes");
  revalidatePath("/mensagens");
  return {
    ok: true,
    message: { desligado: "Salvo. As mensagens automáticas estão desligadas.", teste: "Salvo. Em modo teste, os avisos aparecem na tela e nada é enviado.", ligado: "Salvo. As mensagens automáticas estão ligadas." }[parsed.data.mode],
  };
}

/** Resposta escrita pela recepção. A Meta só aceita texto livre até 24h depois da mensagem do paciente. */
export async function replyInbound(_prev: MessagingResult, form: FormData): Promise<MessagingResult> {
  const user = await requireUser("schedule:write");
  const text = String(form.get("texto") ?? "").trim().slice(0, 2000);
  const row = await db.inboundMessage.findUnique({ where: { id: String(form.get("id") ?? "") } });
  if (!row) return { ok: false, message: "Mensagem não encontrada." };
  if (!text) return { ok: false, message: "Escreva a resposta." };
  if ((await getAutoSettings()).mode !== "ligado") return { ok: false, message: "O envio está desligado. Responda pelo WhatsApp da clínica." };
  if (Date.now() - row.receivedAt.getTime() > 24 * 3600_000) return { ok: false, message: "Já passaram 24 horas: a Meta não aceita mais resposta livre. Ligue ou use o botão WhatsApp na ficha." };
  const r = await sendText(row.from, text);
  if (!r.ok) return { ok: false, message: `Não foi enviada: ${r.error}` };
  await db.inboundMessage.update({ where: { id: row.id }, data: { handledAt: new Date(), handledBy: user.name } });
  await audit(user.id, "whatsapp_resposta", "InboundMessage", row.id, { paciente: row.patientId });
  revalidatePath("/mensagens");
  return { ok: true, message: "Resposta enviada." };
}

export async function markInboundHandled(form: FormData) {
  const user = await requireUser("schedule:write");
  const id = String(form.get("id") ?? "");
  const r = await db.inboundMessage.updateMany({ where: { id, handledAt: null }, data: { handledAt: new Date(), handledBy: user.name } });
  if (r.count) await audit(user.id, "whatsapp_tratada", "InboundMessage", id);
  revalidatePath("/mensagens");
}

/** Só com o pedido do paciente: ele tinha recusado os avisos. */
export async function resumeAutoMessages(form: FormData) {
  const user = await requireUser("patients:write");
  const id = String(form.get("id") ?? "");
  const r = await db.patient.updateMany({ where: { id, autoMessagesOffAt: { not: null } }, data: { autoMessagesOffAt: null } });
  if (r.count) await audit(user.id, "avisos_automaticos_religados", "Patient", id);
  revalidatePath("/mensagens");
}
