import Link from "next/link";
import { Fragment } from "react";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { can, ROLE_LABEL } from "@/lib/permissions";
import { brl } from "@/lib/format";
import { PLACEHOLDERS } from "@/lib/whatsapp";
import {
  resetUserPassword, resetUserTwoFactor, saveInsurance, saveProfessional, saveRoom, saveService, saveSpecialty, saveUser,
  toggleInsurance, toggleProfessional, toggleRoom, toggleService, toggleSpecialty, toggleUser, saveTemplate, toggleTemplate,
  savePlan, togglePlan,
} from "../actions/setup";
import { centsToInput } from "@/lib/money";
import { PAY_MODEL_LABEL } from "@/lib/payroll";
import { KIND_LABEL, SCHEDULABLE_KINDS } from "@/lib/catalog";
import { CrudTable, type FieldDef } from "./crud-table";
import { WhatsAppModeForm } from "./whatsapp-mode-form";
import { getGrowthSettings, getWaitlistRules, getWhatsAppMode } from "@/lib/settings";
import { GrowthSettingsForm } from "./growth-form";
import { WaitlistRulesForm } from "./waitlist-form";
import { AutoMessagesForm } from "./auto-messages-form";
import { getAutoSettings } from "@/lib/messaging/settings";
import { missingConfig } from "@/lib/messaging/cloud-api";
import { META_TEMPLATES } from "@/lib/messaging/policy";
import { formatPhone } from "@/lib/contacts";
import { RecordingForm } from "./recording-form";
import { getRecordingSettings, missingRecordingConfig } from "@/lib/recording/settings";
import { minutesThisMonth } from "@/lib/recording/service";

export const metadata = { title: "Configurações" };

const TABS = [
  ["usuarios", "Usuários e acessos"],
  ["profissionais", "Profissionais"],
  ["salas", "Salas"],
  ["servicos", "Produtos e serviços"],
  ["pacotes", "Pacotes"],
  ["convenios", "Convênios"],
  ["especialidades", "Especialidades"],
  ["mensagens", "Mensagens WhatsApp"],
  ["gravacao", "Gravação com IA"],
  ["oportunidades", "Oportunidades"],
] as const;
type Tab = (typeof TABS)[number][0];

const Dot = ({ color }: { color: string }) => <span className="mr-1.5 inline-block h-2.5 w-2.5 rounded-full align-middle" style={{ background: color }} />;

export default async function Configuracoes({ searchParams }: { searchParams: Promise<{ aba?: string }> }) {
  const user = await requireUser("setup:write");
  const { aba } = await searchParams;
  const tabs = TABS.filter(([t]) => t !== "usuarios" || can(user.role, "users:manage"));
  const tab: Tab = (tabs.find(([t]) => t === aba)?.[0] ?? tabs[0][0]) as Tab;
  const specialties = await db.specialty.findMany({ orderBy: { name: "asc" } });
  const specOptions = specialties.filter((s) => s.active).map((s) => ({ value: s.id, label: s.name }));

  return (
    <div className="space-y-4">
      <h1 className="h1 mb-2">Configurações</h1>
      <nav className="flex flex-wrap gap-1 border-b border-gray-200">
        {tabs.map(([t, label]) => (
          <Link
            key={t}
            href={`/configuracoes?aba=${t}`}
            className={`-mb-px border-b-2 px-3 py-2 text-sm ${t === tab ? "font-medium" : "border-transparent text-gray-600 hover:text-gray-900"}`}
            style={t === tab ? { borderColor: "var(--cor-primaria)", color: "var(--cor-primaria)" } : undefined}
          >
            {label}
          </Link>
        ))}
        {can(user.role, "data:import") && (
          <Link href="/importar" className="-mb-px ml-auto border-b-2 border-transparent px-3 py-2 text-sm text-gray-600 hover:text-gray-900">⬆ Importar dados (Excel)</Link>
        )}
      </nav>
      {tab === "usuarios" && <Users currentId={user.id} isOwner={user.role === "PROPRIETARIO"} specOptions={specOptions} />}
      {tab === "profissionais" && <Professionals specOptions={specOptions} />}
      {tab === "salas" && <Rooms />}
      {tab === "servicos" && <Services specOptions={specOptions} />}
      {tab === "pacotes" && <Plans />}
      {tab === "convenios" && <Insurances />}
      {tab === "especialidades" && <Specialties />}
      {tab === "mensagens" && <Templates />}
      {tab === "gravacao" && <RecordingForm settings={await getRecordingSettings()} missing={missingRecordingConfig()} usedMinutes={await minutesThisMonth()} />}
      {tab === "oportunidades" && <div className="space-y-4"><GrowthSettingsForm {...(await getGrowthSettings())} /><WaitlistRulesForm rules={await getWaitlistRules()} /></div>}
    </div>
  );
}

/** Dá chave a cada célula (listas de elementos precisam de key no React). */
const k = (nodes: React.ReactNode[]) => nodes.map((n, i) => <Fragment key={i}>{n}</Fragment>);

type SpecOpts = { value: string; label: string }[];

async function Users({ currentId, isOwner, specOptions }: { currentId: string; isOwner: boolean; specOptions: SpecOpts }) {
  const users = await db.user.findMany({ include: { professional: { include: { specialty: true } } }, orderBy: { name: "asc" } });
  const roles = Object.entries(ROLE_LABEL).filter(([r]) => isOwner || r !== "PROPRIETARIO").map(([value, label]) => ({ value, label }));
  const pro = { field: "role", values: ["PSICOLOGO", "FONOAUDIOLOGO"] };
  const fields: FieldDef[] = [
    { name: "name", label: "Nome completo", required: true, wide: true },
    { name: "email", label: "E-mail (login)", type: "email", required: true, wide: true },
    { name: "role", label: "Perfil de acesso", type: "select", options: roles, required: true, help: "Define o que a pessoa pode ver e fazer." },
    { name: "specialtyId", label: "Especialidade", type: "select", options: specOptions, required: true, showIf: pro },
    { name: "councilNumber", label: "Nº do conselho (CRP/CRFa)", required: true, showIf: pro },
    { name: "color", label: "Cor na agenda", type: "color", showIf: pro },
  ];
  return (
    <CrudTable
      title="Usuários e acessos"
      description="Quem entra no sistema e com qual perfil. Psicólogos e fonoaudiólogos aparecem na agenda. Ninguém é apagado: desative o acesso de quem saiu."
      noun="usuário"
      createLabel="+ Novo usuário"
      columns={["Nome", "E-mail", "Perfil", "Profissional"]}
      fields={fields}
      save={saveUser}
      toggle={toggleUser}
      extra={[
        { label: "Nova senha", confirm: "Gerar uma nova senha provisória para esta pessoa? A senha atual deixa de funcionar.", action: resetUserPassword },
        { label: "Desligar 2FA", confirm: "Desligar a verificação em duas etapas desta pessoa (por exemplo, se ela perdeu o celular)? Ela poderá ativar de novo em Minha conta.", action: resetUserTwoFactor },
      ]}
      rows={users.map((u) => ({
        id: u.id,
        active: u.active,
        locked: u.role === "PROPRIETARIO" && !isOwner ? "Só o proprietário altera outro proprietário" : undefined,
        // Sem 2FA ativo não há o que desligar; a própria senha e o próprio acesso se mudam em Minha conta
        hide: [...(u.totpEnabledAt ? [] : ["Desligar 2FA"]), ...(u.id === currentId ? ["Nova senha", "toggle"] : [])],
        cells: k([
          <>{u.name}{u.id === currentId && <span className="ml-1 text-xs text-gray-400">(você)</span>}{u.mustChangePassword && <span className="ml-1 rounded bg-amber-50 px-1 text-[10px] text-amber-700">senha provisória</span>}{u.totpEnabledAt && <span className="ml-1 rounded bg-lime-50 px-1 text-[10px] text-lime-800" title="Verificação em duas etapas ativa">2FA</span>}</>,
          u.email,
          ROLE_LABEL[u.role],
          u.professional ? <><Dot color={u.professional.color} />{u.professional.council} {u.professional.councilNumber} · {u.professional.specialty.name}</> : "—",
        ]),
        values: {
          name: u.name, email: u.email, role: u.role,
          specialtyId: u.professional?.specialtyId ?? specOptions[0]?.value ?? "",
          councilNumber: u.professional?.councilNumber ?? "", color: u.professional?.color ?? "#2EAAF5",
        },
      }))}
    />
  );
}

async function Professionals({ specOptions }: { specOptions: SpecOpts }) {
  const pros = await db.professional.findMany({ include: { specialty: true, user: true }, orderBy: { name: "asc" } });
  return (
    <CrudTable
      title="Profissionais"
      description="Profissionais que aparecem como colunas na agenda. Para dar acesso ao sistema, crie também um usuário na aba Usuários."
      noun="profissional"
      createLabel="+ Novo profissional"
      columns={["Nome", "Conselho", "Especialidade", "Remuneração", "Acesso ao sistema"]}
      fields={[
        { name: "name", label: "Nome", required: true, wide: true },
        { name: "council", label: "Conselho", type: "select", required: true, options: [{ value: "CRFA", label: "CRFa (Fonoaudiologia)" }, { value: "CRP", label: "CRP (Psicologia)" }] },
        { name: "councilNumber", label: "Número do conselho", required: true },
        { name: "specialtyId", label: "Especialidade", type: "select", options: specOptions, required: true },
        { name: "color", label: "Cor na agenda", type: "color" },
        { name: "phone", label: "WhatsApp do profissional", placeholder: "(16) 99999-1234", help: "Recebe o aviso automático quando o paciente chega." },
        {
          name: "payModel", label: "Como é pago", type: "select", required: true,
          options: Object.entries(PAY_MODEL_LABEL).map(([value, label]) => ({ value, label })),
          help: "Usado no Financeiro para apurar horas, gerar o fechamento e prever o pagamento no fluxo de caixa.",
        },
        { name: "payRate", label: "Valor da hora (R$)", type: "money", required: true, showIf: { field: "payModel", values: ["POR_HORA"] }, help: "Horas = duração agendada dos atendimentos realizados + horas avulsas lançadas." },
        { name: "payRate", label: "Valor por atendimento (R$)", type: "money", required: true, showIf: { field: "payModel", values: ["POR_ATENDIMENTO"] } },
        { name: "payPercent", label: "Percentual do atendimento (%)", type: "number", required: true, showIf: { field: "payModel", values: ["PERCENTUAL"] } },
        {
          name: "payNoShow", label: "Falta do paciente é paga?", type: "select", required: true, showIf: { field: "payModel", values: ["POR_HORA", "POR_ATENDIMENTO", "PERCENTUAL"] },
          options: [{ value: "nao", label: "Não: só atendimento realizado" }, { value: "sim", label: "Sim: falta também conta" }],
        },
        { name: "pixKey", label: "Chave PIX / dados bancários", showIf: { field: "payModel", values: ["POR_HORA", "POR_ATENDIMENTO", "PERCENTUAL"] } },
        { name: "payNotes", label: "Observações do pagamento", type: "textarea", showIf: { field: "payModel", values: ["POR_HORA", "POR_ATENDIMENTO", "PERCENTUAL"] } },
      ]}
      save={saveProfessional}
      toggle={toggleProfessional}
      rows={pros.map((p) => ({
        id: p.id,
        active: p.active,
        cells: k([
          <><Dot color={p.color} />{p.name}</>, `${p.council === "CRFA" ? "CRFa" : "CRP"} ${p.councilNumber}`, p.specialty.name,
          p.payModel === "NENHUM" ? <span className="text-gray-400">—</span>
            : p.payModel === "PERCENTUAL" ? `${p.payPercent ?? 0}% do atendimento`
            : `${brl(p.payRateCents ?? 0)} ${p.payModel === "POR_HORA" ? "/ hora" : "/ atendimento"}`,
          p.user ? p.user.email : "—",
        ]),
        values: {
          name: p.name, council: p.council, councilNumber: p.councilNumber, specialtyId: p.specialtyId, color: p.color, phone: p.phone ? formatPhone(p.phone) : "",
          payModel: p.payModel, payRate: centsToInput(p.payRateCents), payPercent: p.payPercent != null ? String(p.payPercent) : "",
          payNoShow: p.payNoShow ? "sim" : "nao", pixKey: p.pixKey ?? "", payNotes: p.payNotes ?? "",
        },
      }))}
    />
  );
}

async function Rooms() {
  const rooms = await db.room.findMany({ orderBy: { name: "asc" } });
  return (
    <CrudTable
      title="Salas"
      description="Salas e cabines. Não é possível desativar uma sala com atendimentos futuros."
      noun="sala"
      createLabel="+ Nova sala"
      columns={["Sala", "Descrição"]}
      fields={[
        { name: "name", label: "Nome", required: true, wide: true },
        { name: "description", label: "Descrição (equipamentos, uso)", type: "textarea" },
      ]}
      save={saveRoom}
      toggle={toggleRoom}
      rows={rooms.map((r) => ({ id: r.id, active: r.active, cells: k([r.name, r.description ?? "—"]), values: { name: r.name, description: r.description ?? "" } }))}
    />
  );
}

const SCHEDULABLE: string[] = SCHEDULABLE_KINDS;

async function Services({ specOptions }: { specOptions: SpecOpts }) {
  const services = await db.service.findMany({ include: { specialty: true }, orderBy: [{ kind: "asc" }, { specialty: { name: "asc" } }, { name: "asc" }] });
  return (
    <CrudTable
      title="Produtos e serviços"
      description="Tudo o que a clínica atende ou vende: consultas, avaliações, sessões, exames e produtos. Duração e preço são usados ao agendar; mudar o preço não altera atendimentos já marcados. Produtos não aparecem na agenda."
      noun="item"
      createLabel="+ Novo produto ou serviço"
      columns={["Nome", "Tipo", "Especialidade", "Duração", "Preço", "TUSS"]}
      fields={[
        { name: "name", label: "Nome", required: true, wide: true, placeholder: "Ex.: Sessão de fonoterapia" },
        { name: "kind", label: "Tipo", type: "select", required: true, options: Object.entries(KIND_LABEL).map(([value, label]) => ({ value, label })) },
        { name: "specialtyId", label: "Especialidade", type: "select", options: specOptions, required: true },
        { name: "durationMin", label: "Duração (minutos)", type: "number", required: true, showIf: { field: "kind", values: SCHEDULABLE } },
        { name: "price", label: "Preço (R$)", type: "money", required: true },
        { name: "tussCode", label: "Código TUSS", help: "Opcional; usado no faturamento de convênios." },
        { name: "nbsCode", label: "Código NBS (nota fiscal)", help: "Código do serviço na NFS-e nacional. Confirme com o contador: é ele que garante a redução de 60% de IBS/CBS para serviços de saúde." },
        { name: "description", label: "Descrição", type: "textarea" },
      ]}
      save={saveService}
      toggle={toggleService}
      rows={services.map((s) => ({
        id: s.id,
        active: s.active,
        cells: k([
          s.name, KIND_LABEL[s.kind], <><Dot color={s.specialty.color} />{s.specialty.name}</>,
          s.kind === "PRODUTO" ? "—" : `${s.durationMin} min`, brl(s.priceCents), s.tussCode ?? "—",
        ]),
        values: {
          name: s.name, kind: s.kind, specialtyId: s.specialtyId, durationMin: String(s.durationMin),
          price: centsToInput(s.priceCents), tussCode: s.tussCode ?? "", nbsCode: s.nbsCode ?? "", description: s.description ?? "",
        },
      }))}
    />
  );
}

async function Plans() {
  const [plans, services] = await Promise.all([
    db.packagePlan.findMany({ include: { service: true, _count: { select: { packages: true } } }, orderBy: { name: "asc" } }),
    db.service.findMany({ where: { active: true, kind: { not: "PRODUTO" } }, orderBy: { name: "asc" } }),
  ]);
  return (
    <CrudTable
      title="Pacotes de sessões"
      description="Pacotes que a clínica vende (ex.: 10 sessões de fonoterapia). Ao abrir um pacote na ficha do paciente, você escolhe um destes e o sistema controla sessões usadas, agendadas e o saldo. Autorizações de convênio são abertas direto na ficha."
      noun="pacote"
      createLabel="+ Novo pacote"
      columns={["Pacote", "Serviço", "Sessões", "Preço", "Por sessão", "Validade", "Vendidos"]}
      fields={[
        { name: "name", label: "Nome do pacote", required: true, wide: true, placeholder: "Ex.: Fonoterapia: 10 sessões" },
        { name: "serviceId", label: "Serviço", type: "select", required: true, options: services.map((s) => ({ value: s.id, label: s.name })) },
        { name: "sessions", label: "Quantidade de sessões", type: "number", required: true },
        { name: "price", label: "Preço do pacote (R$)", type: "money", required: true },
        { name: "validityDays", label: "Validade (dias)", type: "number", help: "Opcional. Ex.: 90. Depois disso não dá para agendar sessões do pacote." },
      ]}
      save={savePlan}
      toggle={togglePlan}
      rows={plans.map((p) => ({
        id: p.id,
        active: p.active,
        cells: k([
          p.name, p.service.name, p.sessions, brl(p.priceCents), brl(Math.round(p.priceCents / p.sessions)),
          p.validityDays ? `${p.validityDays} dias` : "—", p._count.packages,
        ]),
        values: {
          name: p.name, serviceId: p.serviceId, sessions: String(p.sessions), price: centsToInput(p.priceCents),
          validityDays: p.validityDays ? String(p.validityDays) : "",
        },
      }))}
    />
  );
}

async function Insurances() {
  const providers = await db.insuranceProvider.findMany({ include: { _count: { select: { patients: true } } }, orderBy: { name: "asc" } });
  return (
    <CrudTable
      title="Convênios"
      description="Operadoras aceitas pela clínica."
      noun="convênio"
      createLabel="+ Novo convênio"
      columns={["Operadora", "Registro ANS", "Pacientes"]}
      fields={[
        { name: "name", label: "Nome da operadora", required: true, wide: true },
        { name: "ansCode", label: "Registro ANS" },
      ]}
      save={saveInsurance}
      toggle={toggleInsurance}
      rows={providers.map((p) => ({ id: p.id, active: p.active, cells: k([p.name, p.ansCode ?? "—", p._count.patients]), values: { name: p.name, ansCode: p.ansCode ?? "" } }))}
    />
  );
}

async function Specialties() {
  const specs = await db.specialty.findMany({ include: { _count: { select: { professionals: true, services: true } } }, orderBy: { name: "asc" } });
  return (
    <CrudTable
      title="Especialidades"
      description="Áreas de atendimento. A cor é usada na agenda quando ela está colorida por especialidade."
      noun="especialidade"
      createLabel="+ Nova especialidade"
      columns={["Especialidade", "Profissionais", "Serviços"]}
      fields={[
        { name: "name", label: "Nome", required: true, wide: true },
        { name: "color", label: "Cor na agenda", type: "color" },
      ]}
      save={saveSpecialty}
      toggle={toggleSpecialty}
      rows={specs.map((s) => ({
        id: s.id, active: s.active,
        cells: k([<><Dot color={s.color} />{s.name}</>, s._count.professionals, s._count.services]),
        values: { name: s.name, color: s.color },
      }))}
    />
  );
}

async function Templates() {
  const [templates, mode, auto] = await Promise.all([db.messageTemplate.findMany({ orderBy: { name: "asc" } }), getWhatsAppMode(), getAutoSettings()]);
  return (
    <div className="space-y-4">
    <AutoMessagesForm settings={auto} missing={missingConfig()} templates={Object.entries(META_TEMPLATES).map(([name, t]) => ({ name, body: t.body, footer: t.footer ?? null, buttons: t.buttons.map((b) => b.label) }))} />
    <WhatsAppModeForm mode={mode} />
    <CrudTable
      title="Mensagens enviadas pela recepção"
      description="Textos prontos usados no botão WhatsApp da agenda e da ficha. O sistema abre o WhatsApp de quem clicou com a mensagem preenchida; a pessoa confere e envia."
      noun="modelo"
      createLabel="+ Novo modelo"
      columns={["Modelo", "Texto"]}
      fields={[
        { name: "name", label: "Nome do modelo", required: true, wide: true },
        {
          name: "body", label: "Mensagem", type: "textarea", required: true,
          help: `Campos que o sistema preenche: ${PLACEHOLDERS.map(([k, d]) => `${k} (${d})`).join(", ")}.`,
        },
      ]}
      save={saveTemplate}
      toggle={toggleTemplate}
      rows={templates.map((t) => ({
        id: t.id, active: t.active,
        cells: k([t.name, <span key="b" className="line-clamp-2 text-xs text-gray-600">{t.body}</span>]),
        values: { name: t.name, body: t.body },
      }))}
    />
    </div>
  );
}
