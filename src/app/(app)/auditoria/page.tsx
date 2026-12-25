import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { brl, dayRangeSP, fmtDateTime, fmtDay } from "@/lib/format";

export const metadata = { title: "Auditoria" };

const ENTITY_LABEL: Record<string, string> = {
  Appointment: "Atendimento", Patient: "Paciente", User: "Usuário", Professional: "Profissional", Room: "Sala",
  Service: "Serviço", InsuranceProvider: "Convênio", Specialty: "Especialidade", Import: "Importação", MessageTemplate: "Modelo de mensagem", Setting: "Preferência",
  PackagePlan: "Pacote (catálogo)", SessionPackage: "Pacote do paciente", CashEntry: "Lançamento financeiro", WorkLog: "Horas avulsas",
  ProfessionalPayout: "Fechamento de profissional", ClinicalNote: "Registro do prontuário", Exam: "Exame", SessionRecording: "Gravação de sessão", RecordingConsent: "Termo de gravação",
  ScheduleBlock: "Bloqueio de agenda", InsuranceBatch: "Lote de convênio", InsuranceClaim: "Atendimento faturado", BillingCheck: "Conferência antiglosa",
};
const ACTION_LABEL: Record<string, string> = {
  criar: "criou", editar: "editou", desativar: "desativou", reativar: "reativou", visualizar: "visualizou",
  agendar: "agendou", remarcar: "remarcou", confirmar: "confirmou", chegou: "registrou chegada", iniciar: "iniciou",
  finalizar: "finalizou", faltou: "registrou falta", cancelar: "cancelou", login: "entrou no sistema",
  login_falhou: "tentativa de login falhou", trocar_senha: "trocou a senha", redefinir_senha: "redefiniu a senha",
  importar: "importou", whatsapp: "abriu WhatsApp para", lembrete_enviado: "marcou lembrete enviado", lembrete_desfeito: "desmarcou lembrete de", "2fa_falhou": "errou o código de 2 etapas", "2fa_recuperacao": "usou código de recuperação",
  criar_link_calendario: "criou link de agenda", trocar_link_calendario: "trocou link de agenda", desativar_link_calendario: "desativou link de agenda",
  cancelar_serie: "cancelou a série de", abrir_pacote: "abriu", cancelar_pacote: "cancelou", lancar: "lançou", receber: "registrou recebimento de",
  pagar: "registrou pagamento de", lancar_horas: "lançou", remover_horas: "removeu", gerar_fechamento: "gerou", aprovar_fechamento: "APROVOU pagamento do",
  pagar_fechamento: "pagou", cancelar_fechamento: "cancelou",
  visualizar_prontuario: "abriu o prontuário de", registrar_rascunho: "escreveu rascunho de", registrar_assinar: "registrou e assinou",
  editar_rascunho: "editou rascunho de", editar_assinar: "editou e assinou", assinar: "assinou", descartar_rascunho: "descartou rascunho de", adendo: "acrescentou adendo a",
  lista_espera_incluir: "incluiu na lista de espera", bloquear: "bloqueou a agenda em", desbloquear: "removeu", falta_automatica: "registrou falta automática de", editar_precos: "alterou a tabela de preços de",
  paciente_confirmou_link: "(paciente) confirmou pelo link", paciente_pediu_remarcacao: "(paciente) pediu para remarcar",
  conferir_faturamento: "fez a", valor_da_tabela: "aplicou o valor da tabela na", montar_lote: "montou", enviar_lote: "registrou o envio do", cancelar_lote: "cancelou",
  retirar_do_lote: "retirou do lote o", receber_convenio: "registrou recebimento do", estornar_convenio: "estornou recebimento do", tratar_glosa: "tratou a glosa do",
  gravar_sessao: "iniciou", descartar_gravacao: "descartou", gerar_rascunho_ia: "gerou com IA o rascunho de", registrar_termo_gravacao: "registrou autorização no",
  recusar_termo_gravacao: "registrou recusa no", revogar_termo_gravacao: "revogou o",
  novos_codigos_recuperacao: "gerou novos códigos de recuperação", ativar_2fa: "ativou a verificação em duas etapas", desativar_2fa: "desativou a verificação em duas etapas",
};
const FIELD_LABEL: Record<string, string> = {
  name: "nome", email: "e-mail", role: "perfil", active: "situação", color: "cor", description: "descrição",
  councilNumber: "nº conselho", council: "conselho", specialtyId: "especialidade", durationMin: "duração",
  priceCents: "preço", tussCode: "TUSS", ansCode: "registro ANS", startsAt: "horário", professionalId: "profissional",
  roomId: "sala", cpf: "CPF", rg: "RG", birthDate: "nascimento", address: "endereço", alerts: "alerta", notes: "observações",
  consentLgpdAt: "consentimento LGPD", contatos: "contatos", responsavel: "responsável", convenio: "convênio", body: "texto", modelo: "modelo",
  phone: "WhatsApp", salas: "salas indicadas", jornada: "horário de atendimento", somDeChegada: "som do aviso de chegada", reason: "motivo", endsAt: "fim",
  requiresGuide: "exige guia", requiresAuthorization: "exige autorização", requiresCard: "exige carteirinha", authorizationValidityDays: "validade da autorização",
  billingDeadlineDays: "prazo para faturar", paymentTermDays: "prazo de pagamento", requiredDocuments: "documentos", autorizadoPor: "autorizado por", motivo: "motivo", origem: "origem",
};

type Search = { entidade?: string; usuario?: string; de?: string; ate?: string; registro?: string };

export default async function Auditoria({ searchParams }: { searchParams: Promise<Search> }) {
  await requireUser("audit:read");
  const sp = await searchParams;
  const valid = (d?: string) => (d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : undefined);
  const where: Prisma.AuditLogWhereInput = {
    ...(sp.entidade ? { entity: sp.entidade } : {}),
    ...(sp.usuario ? { userId: sp.usuario } : {}),
    ...(sp.registro ? { entityId: sp.registro } : {}),
    at: {
      ...(valid(sp.de) ? { gte: dayRangeSP(sp.de!).start } : {}),
      ...(valid(sp.ate) ? { lt: dayRangeSP(sp.ate!).end } : {}),
    },
  };
  const [logs, users] = await Promise.all([
    db.auditLog.findMany({ where, include: { user: true }, orderBy: { at: "desc" }, take: 500 }),
    db.user.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  return (
    <div>
      <h1 className="h1 mb-1">Auditoria</h1>
      <p className="mb-3 text-sm text-gray-500">Quem fez o quê e quando, com o antes e o depois de cada alteração. Os registros não podem ser alterados nem apagados.</p>
      <form className="mb-3 flex flex-wrap items-end gap-2 text-sm">
        <label className="text-xs text-gray-600">Tipo<br />
          <select className="input-inline" name="entidade" defaultValue={sp.entidade ?? ""}>
            <option value="">Todos</option>
            {Object.entries(ENTITY_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
        <label className="text-xs text-gray-600">Usuário<br />
          <select className="input-inline" name="usuario" defaultValue={sp.usuario ?? ""}>
            <option value="">Todos</option>
            {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
        </label>
        <label className="text-xs text-gray-600">De<br /><input className="input-inline" type="date" name="de" defaultValue={sp.de} /></label>
        <label className="text-xs text-gray-600">Até<br /><input className="input-inline" type="date" name="ate" defaultValue={sp.ate} /></label>
        {sp.registro && <input type="hidden" name="registro" value={sp.registro} />}
        <button className="btn">Filtrar</button>
        <Link href="/auditoria" className="btn-ghost px-3 py-1.5">Limpar</Link>
        <span className="ml-auto text-xs text-gray-500">{logs.length === 500 ? "Mostrando as 500 mais recentes" : `${logs.length} registro(s)`}</span>
      </form>
      <div className="card overflow-x-auto">
        <table className="table">
          <thead><tr><th>Quando</th><th>Quem</th><th>O quê</th><th>Detalhes</th></tr></thead>
          <tbody>
            {logs.map((l) => (
              <tr key={String(l.id)}>
                <td className="whitespace-nowrap">{fmtDateTime(l.at)}</td>
                <td>{l.user?.name ?? "—"}</td>
                <td>
                  {ACTION_LABEL[l.action] ?? l.action} · {ENTITY_LABEL[l.entity] ?? l.entity}
                  {l.entityId && (
                    <Link className="ml-1 text-xs text-gray-400 hover:underline" href={`/auditoria?registro=${l.entityId}`} title="Ver todo o histórico deste registro">histórico</Link>
                  )}
                </td>
                <td className="text-xs"><Details data={l.data} /></td>
              </tr>
            ))}
            {logs.length === 0 && <tr><td colSpan={4} className="py-6 text-center text-gray-500">Nenhum registro com esses filtros.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function show(v: unknown): string {
  if (v === null || v === undefined || v === "") return "(vazio)";
  if (typeof v === "boolean") return v ? "sim" : "não";
  // Datas sem horário (nascimento, validade) ficam gravadas à meia-noite UTC
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}T00:00:00(\.000)?Z$/.test(v)) return fmtDay(new Date(v));
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}T/.test(v)) return fmtDateTime(new Date(v));
  return String(v);
}

function Details({ data }: { data: Prisma.JsonValue }) {
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const entries = Object.entries(data as Record<string, unknown>);
  // Remarcação: { antes: {...}, depois: {...} }
  if ("antes" in data && "depois" in data) {
    const a = (data as Record<string, Record<string, unknown>>).antes;
    const d = (data as Record<string, Record<string, unknown>>).depois;
    return <span>horário: {show(a.startsAt)} → <strong>{show(d.startsAt)}</strong>{a.professionalId !== d.professionalId && " · trocou profissional"}{a.roomId !== d.roomId && " · trocou sala"}{"origem" in data && ` · ${show(data.origem)}`}</span>;
  }
  const diffs = entries.filter(([, v]) => v && typeof v === "object" && "de" in (v as object) && "para" in (v as object));
  if (diffs.length) {
    return (
      <ul className="space-y-0.5">
        {diffs.map(([k, v]) => {
          const { de, para } = v as { de: unknown; para: unknown };
          if (k === "priceCents") return <li key={k}><span className="text-gray-500">preço:</span> <span className="text-red-700 line-through">{brl(Number(de))}</span> → <span className="text-lime-800">{brl(Number(para))}</span></li>;
          return <li key={k}><span className="text-gray-500">{FIELD_LABEL[k] ?? k}:</span> <span className="text-red-700 line-through">{show(de)}</span> → <span className="text-lime-800">{show(para)}</span></li>;
        })}
      </ul>
    );
  }
  if (entries.length === 0) return <span className="text-gray-400">sem alterações</span>;
  return <span className="text-gray-500">{entries.map(([k, v]) => `${FIELD_LABEL[k] ?? k}: ${typeof v === "object" ? JSON.stringify(v) : show(v)}`).join(" · ")}</span>;
}
