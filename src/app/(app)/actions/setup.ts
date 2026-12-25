"use server";
/**
 * Configurações: criar, editar e desativar (nunca apagar) usuários, profissionais, salas,
 * serviços, convênios e especialidades. Toda alteração grava na auditoria o antes e o depois.
 */
import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { Prisma, type Role } from "@prisma/client";
import { db } from "@/lib/db";
import { audit, changes } from "@/lib/audit";
import { requireUser, type CurrentUser } from "@/lib/auth";
import { getOperationSettings, getWhatsAppMode, OPERATION_KEYS, setSetting, type OperationSettings } from "@/lib/settings";
import { normalizePhone } from "@/lib/contacts";
import { parseMoney } from "@/lib/money";

export type SetupState = { ok: boolean; message: string } | null;

const ROLES = ["PROPRIETARIO", "ADMINISTRADOR", "SECRETARIA", "PSICOLOGO", "FONOAUDIOLOGO", "FINANCEIRO", "AUDITORIA"] as const;
const PRO_ROLES: Role[] = ["PSICOLOGO", "FONOAUDIOLOGO"];
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Cor inválida");
const optText = z.string().trim().optional().transform((v) => (v ? v : null));
const id = z.string().optional().transform((v) => (v ? v : undefined));

const fields = (form: FormData) => Object.fromEntries([...form.entries()].map(([k, v]) => [k, typeof v === "string" ? v : ""]));
const firstError = (e: z.ZodError) => e.issues[0]?.message ?? "Dados inválidos";
const isUnique = (err: unknown) => err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";

function done(message: string): SetupState {
  revalidatePath("/configuracoes");
  revalidatePath("/agenda");
  return { ok: true, message };
}

function tempPassword() {
  return crypto.randomBytes(8).toString("base64url").slice(0, 10);
}

/* ============================ Usuários ============================ */

const UserSchema = z.object({
  id,
  name: z.string().trim().min(3, "Informe o nome completo"),
  email: z.string().trim().toLowerCase().email("E-mail inválido"),
  role: z.enum(ROLES),
  councilNumber: optText,
  specialtyId: optText,
  color: color.optional().or(z.literal("")).transform((v) => v || "#2EAAF5"),
});

/** Regras que evitam perder o acesso ao sistema ou escalar privilégios. */
async function userGuard(admin: CurrentUser, target: { id: string; role: Role; active: boolean } | null, next: { role?: Role; active?: boolean }) {
  if (next.role === "PROPRIETARIO" && admin.role !== "PROPRIETARIO") return "Só o proprietário pode dar o perfil de proprietário.";
  if (!target) return null;
  if (target.role === "PROPRIETARIO" && admin.role !== "PROPRIETARIO") return "Só o proprietário pode alterar outro proprietário.";
  if (target.id === admin.id && next.role && next.role !== target.role) return "Você não pode mudar o seu próprio perfil.";
  if (target.id === admin.id && next.active === false) return "Você não pode desativar o seu próprio acesso.";
  const losingOwner = target.role === "PROPRIETARIO" && target.active && (next.active === false || (next.role && next.role !== "PROPRIETARIO"));
  if (losingOwner) {
    const owners = await db.user.count({ where: { role: "PROPRIETARIO", active: true } });
    if (owners <= 1) return "O sistema precisa ter pelo menos um proprietário ativo.";
  }
  return null;
}

export async function saveUser(_prev: SetupState, form: FormData): Promise<SetupState> {
  const admin = await requireUser("users:manage");
  const parsed = UserSchema.safeParse(fields(form));
  if (!parsed.success) return { ok: false, message: firstError(parsed.error) };
  const u = parsed.data;
  const isPro = PRO_ROLES.includes(u.role);
  if (isPro && (!u.specialtyId || !u.councilNumber)) return { ok: false, message: "Profissional precisa de especialidade e número do conselho." };
  const council = u.role === "PSICOLOGO" ? ("CRP" as const) : ("CRFA" as const);

  const before = u.id ? await db.user.findUnique({ where: { id: u.id }, include: { professional: true } }) : null;
  if (u.id && !before) return { ok: false, message: "Usuário não encontrado." };
  const blocked = await userGuard(admin, before, { role: u.role });
  if (blocked) return { ok: false, message: blocked };

  try {
    if (!before) {
      const temp = tempPassword();
      const user = await db.user.create({
        data: {
          name: u.name, email: u.email, role: u.role, passwordHash: await bcrypt.hash(temp, 12), mustChangePassword: true,
          professional: isPro
            ? { create: { name: u.name, council, councilNumber: u.councilNumber!, specialtyId: u.specialtyId!, color: u.color } }
            : undefined,
        },
      });
      await audit(admin.id, "criar", "User", user.id, { nome: u.name, email: u.email, perfil: u.role });
      return done(`Usuário criado. Senha provisória: ${temp} (anote e entregue à pessoa; ela troca no primeiro acesso).`);
    }

    await db.$transaction(async (tx) => {
      await tx.user.update({ where: { id: before.id }, data: { name: u.name, email: u.email, role: u.role } });
      if (isPro) {
        const pro = { name: u.name, council, councilNumber: u.councilNumber!, specialtyId: u.specialtyId!, color: u.color, active: true };
        if (before.professional) await tx.professional.update({ where: { id: before.professional.id }, data: pro });
        else await tx.professional.create({ data: { ...pro, userId: before.id } });
      } else if (before.professional?.active) {
        // Deixou de ser profissional: sai da agenda, mas o histórico de atendimentos fica
        await tx.professional.update({ where: { id: before.professional.id }, data: { active: false } });
      }
    });
    const diff = {
      ...changes(before, { name: u.name, email: u.email, role: u.role }, ["name", "email", "role"]),
      ...(before.professional && isPro
        ? changes(before.professional, { councilNumber: u.councilNumber!, specialtyId: u.specialtyId!, color: u.color }, ["councilNumber", "specialtyId", "color"])
        : {}),
    };
    await audit(admin.id, "editar", "User", before.id, diff);
    return done("Alterações salvas.");
  } catch (err) {
    if (isUnique(err)) return { ok: false, message: "Já existe um usuário com este e-mail." };
    throw err;
  }
}

export async function toggleUser(userId: string): Promise<SetupState> {
  const admin = await requireUser("users:manage");
  const u = await db.user.findUnique({ where: { id: userId }, include: { professional: true } });
  if (!u) return { ok: false, message: "Usuário não encontrado." };
  const blocked = await userGuard(admin, u, { active: !u.active });
  if (blocked) return { ok: false, message: blocked };
  await db.$transaction([
    db.user.update({ where: { id: u.id }, data: { active: !u.active } }),
    ...(u.professional ? [db.professional.update({ where: { id: u.professional.id }, data: { active: !u.active } })] : []),
  ]);
  await audit(admin.id, u.active ? "desativar" : "reativar", "User", u.id, { active: { de: u.active, para: !u.active } });
  return done(u.active ? "Acesso desativado." : "Acesso reativado.");
}

export async function resetUserPassword(userId: string): Promise<SetupState> {
  const admin = await requireUser("users:manage");
  const u = await db.user.findUnique({ where: { id: userId } });
  if (!u) return { ok: false, message: "Usuário não encontrado." };
  if (u.role === "PROPRIETARIO" && admin.role !== "PROPRIETARIO") return { ok: false, message: "Só o proprietário pode redefinir a senha de outro proprietário." };
  const temp = tempPassword();
  await db.user.update({ where: { id: u.id }, data: { passwordHash: await bcrypt.hash(temp, 12), mustChangePassword: true } });
  await audit(admin.id, "redefinir_senha", "User", u.id);
  return done(`Nova senha provisória de ${u.name}: ${temp} (a pessoa troca no próximo acesso).`);
}

/** Para quem perdeu o celular: desliga a verificação em duas etapas (a pessoa ativa de novo depois). */
export async function resetUserTwoFactor(userId: string): Promise<SetupState> {
  const admin = await requireUser("users:manage");
  const u = await db.user.findUnique({ where: { id: userId } });
  if (!u) return { ok: false, message: "Usuário não encontrado." };
  if (u.role === "PROPRIETARIO" && admin.role !== "PROPRIETARIO") return { ok: false, message: "Só o proprietário pode alterar outro proprietário." };
  if (!u.totpEnabledAt) return { ok: false, message: `${u.name} não usa verificação em duas etapas.` };
  await db.user.update({ where: { id: u.id }, data: { totpSecret: null, totpEnabledAt: null, recoveryCodes: [] } });
  await audit(admin.id, "desativar_2fa", "User", u.id, { porAdministrador: true });
  return done(`Verificação em duas etapas de ${u.name} desligada. Peça para a pessoa ativar de novo em Minha conta.`);
}

export async function changePassword(_prev: SetupState, form: FormData): Promise<SetupState> {
  const user = await requireUser();
  const current = String(form.get("atual") ?? "");
  const next = String(form.get("nova") ?? "");
  if (next.length < 10) return { ok: false, message: "A nova senha precisa ter pelo menos 10 caracteres." };
  if (next === current) return { ok: false, message: "A nova senha precisa ser diferente da atual." };
  if (!(await bcrypt.compare(current, user.passwordHash))) return { ok: false, message: "Senha atual incorreta." };
  await db.user.update({ where: { id: user.id }, data: { passwordHash: await bcrypt.hash(next, 12), mustChangePassword: false } });
  await audit(user.id, "trocar_senha", "User", user.id);
  revalidatePath("/", "layout");
  return { ok: true, message: "Senha alterada." };
}

/* ============================ Profissionais ============================ */

const ProfessionalSchema = z.object({
  id,
  name: z.string().trim().min(3, "Informe o nome"),
  council: z.enum(["CRP", "CRFA"]),
  councilNumber: z.string().trim().min(1, "Informe o número do conselho"),
  specialtyId: z.string().min(1, "Escolha a especialidade"),
  color,
  phone: z.string().optional().transform((v) => (v?.trim() ? normalizePhone(v) : null)).pipe(z.string().regex(/^55\d{10,11}$/, "WhatsApp do profissional: use DDD e número").nullable()),
  payModel: z.enum(["NENHUM", "POR_HORA", "POR_ATENDIMENTO", "PERCENTUAL"]).default("NENHUM"),
  payRate: z.string().optional().transform((v) => (v?.trim() ? Math.round(parseMoney(v) * 100) : null)).pipe(z.number({ message: "Valor inválido" }).nonnegative("Valor inválido").nullable()),
  payPercent: z.string().optional().transform((v) => (v?.trim() ? Number(v.replace(",", ".")) : null)).pipe(z.number({ message: "Percentual inválido" }).min(0).max(100, "Percentual até 100").nullable()),
  payNoShow: z.string().optional().transform((v) => v === "sim"),
  pixKey: optText,
  payNotes: optText,
});

export async function saveProfessional(_prev: SetupState, form: FormData): Promise<SetupState> {
  const admin = await requireUser("setup:write");
  const parsed = ProfessionalSchema.safeParse(fields(form));
  if (!parsed.success) return { ok: false, message: firstError(parsed.error) };
  const { id: pid, payRate, ...rest } = parsed.data;
  if (rest.payModel === "POR_HORA" || rest.payModel === "POR_ATENDIMENTO") {
    if (!payRate) return { ok: false, message: rest.payModel === "POR_HORA" ? "Informe o valor da hora." : "Informe o valor por atendimento." };
  }
  if (rest.payModel === "PERCENTUAL" && !rest.payPercent) return { ok: false, message: "Informe o percentual do repasse." };
  const data = {
    ...rest,
    payRateCents: rest.payModel === "POR_HORA" || rest.payModel === "POR_ATENDIMENTO" ? payRate : null,
    payPercent: rest.payModel === "PERCENTUAL" ? rest.payPercent : null,
  };
  if (!pid) {
    const p = await db.professional.create({ data });
    await audit(admin.id, "criar", "Professional", p.id, data);
    return done("Profissional cadastrado (sem acesso ao sistema; para dar acesso, crie um usuário).");
  }
  const before = await db.professional.findUnique({ where: { id: pid } });
  if (!before) return { ok: false, message: "Profissional não encontrado." };
  await db.professional.update({ where: { id: pid }, data });
  if (before.userId && before.name !== data.name) await db.user.update({ where: { id: before.userId }, data: { name: data.name } });
  await audit(admin.id, "editar", "Professional", pid, changes(before, data, ["name", "council", "councilNumber", "specialtyId", "color", "phone", "payModel", "payRateCents", "payPercent", "payNoShow", "pixKey", "payNotes"]));
  return done("Alterações salvas.");
}

export async function toggleProfessional(pid: string): Promise<SetupState> {
  const admin = await requireUser("setup:write");
  const p = await db.professional.findUnique({ where: { id: pid } });
  if (!p) return { ok: false, message: "Profissional não encontrado." };
  if (p.active) {
    const future = await db.appointment.count({ where: { professionalId: pid, startsAt: { gte: new Date() }, status: { in: ["AGENDADO", "CONFIRMADO"] } } });
    if (future > 0) return { ok: false, message: `Este profissional tem ${future} atendimento(s) futuro(s). Remarque ou cancele antes de desativar.` };
  }
  await db.professional.update({ where: { id: pid }, data: { active: !p.active } });
  await audit(admin.id, p.active ? "desativar" : "reativar", "Professional", pid, { active: { de: p.active, para: !p.active } });
  return done(p.active ? "Profissional desativado." : "Profissional reativado.");
}

/* ============================ Salas ============================ */

const RoomSchema = z.object({ id, name: z.string().trim().min(1, "Informe o nome da sala"), description: optText });

export async function saveRoom(_prev: SetupState, form: FormData): Promise<SetupState> {
  const admin = await requireUser("setup:write");
  const parsed = RoomSchema.safeParse(fields(form));
  if (!parsed.success) return { ok: false, message: firstError(parsed.error) };
  const { id: rid, ...data } = parsed.data;
  try {
    if (!rid) {
      const r = await db.room.create({ data });
      await audit(admin.id, "criar", "Room", r.id, data);
      return done("Sala criada.");
    }
    const before = await db.room.findUniqueOrThrow({ where: { id: rid } });
    await db.room.update({ where: { id: rid }, data });
    await audit(admin.id, "editar", "Room", rid, changes(before, data, ["name", "description"]));
    return done("Alterações salvas.");
  } catch (err) {
    if (isUnique(err)) return { ok: false, message: "Já existe uma sala com este nome." };
    throw err;
  }
}

export async function toggleRoom(rid: string): Promise<SetupState> {
  const admin = await requireUser("setup:write");
  const r = await db.room.findUnique({ where: { id: rid } });
  if (!r) return { ok: false, message: "Sala não encontrada." };
  if (r.active) {
    const future = await db.appointment.count({ where: { roomId: rid, startsAt: { gte: new Date() }, status: { in: ["AGENDADO", "CONFIRMADO"] } } });
    if (future > 0) return { ok: false, message: `Esta sala tem ${future} atendimento(s) futuro(s). Mude-os de sala antes de desativar.` };
  }
  await db.room.update({ where: { id: rid }, data: { active: !r.active } });
  await audit(admin.id, r.active ? "desativar" : "reativar", "Room", rid, { active: { de: r.active, para: !r.active } });
  return done(r.active ? "Sala desativada." : "Sala reativada.");
}

/* ============================ Serviços e preços ============================ */

const KINDS = ["CONSULTA", "AVALIACAO", "SESSAO", "EXAME", "PRODUTO", "OUTRO"] as const;
// Aceita "150", "150.5", "150,00" ou "1.500,00"
const price = z.string().trim().transform(parseMoney).pipe(z.number({ message: "Preço inválido" }).nonnegative("Preço inválido"));

const ServiceSchema = z
  .object({
    id,
    name: z.string().trim().min(2, "Informe o nome"),
    kind: z.enum(KINDS).default("SESSAO"),
    specialtyId: z.string().min(1, "Escolha a especialidade"),
    durationMin: z.coerce.number().int().min(0).max(480).default(0),
    price,
    tussCode: optText,
    nbsCode: optText,
    description: optText,
    // Salas indicadas, separadas por vírgula (vazio = qualquer sala)
    roomIds: z.string().optional().transform((v) => (v ? v.split(",").filter(Boolean) : [])),
  })
  .refine((s) => s.kind === "PRODUTO" || s.durationMin >= 5, { message: "Duração mínima de 5 minutos (produtos não precisam de duração)" });

export async function saveService(_prev: SetupState, form: FormData): Promise<SetupState> {
  const admin = await requireUser("setup:write");
  const parsed = ServiceSchema.safeParse(fields(form));
  if (!parsed.success) return { ok: false, message: firstError(parsed.error) };
  const { id: sid, price, ...rest } = parsed.data;
  const data = { ...rest, priceCents: Math.round(price * 100) };
  if (!sid) {
    const s = await db.service.create({ data });
    await audit(admin.id, "criar", "Service", s.id, data);
    return done(data.kind === "PRODUTO" ? "Produto criado." : "Serviço criado.");
  }
  const before = await db.service.findUnique({ where: { id: sid } });
  if (!before) return { ok: false, message: "Serviço não encontrado." };
  await db.service.update({ where: { id: sid }, data });
  await audit(admin.id, "editar", "Service", sid, {
    ...changes(before, data, ["name", "kind", "specialtyId", "durationMin", "priceCents", "tussCode", "nbsCode", "description"]),
    ...(before.roomIds.join() !== data.roomIds.join() ? { salas: { de: before.roomIds.length, para: data.roomIds.length } } : {}),
  });
  const note = before.priceCents !== data.priceCents ? " O novo preço vale para os próximos agendamentos; os já marcados mantêm o preço original." : "";
  return done(`Alterações salvas.${note}`);
}

export async function toggleService(sid: string): Promise<SetupState> {
  const admin = await requireUser("setup:write");
  const s = await db.service.findUnique({ where: { id: sid } });
  if (!s) return { ok: false, message: "Serviço não encontrado." };
  await db.service.update({ where: { id: sid }, data: { active: !s.active } });
  await audit(admin.id, s.active ? "desativar" : "reativar", "Service", sid, { active: { de: s.active, para: !s.active } });
  return done(s.active ? "Serviço desativado (não aparece mais para novos agendamentos)." : "Serviço reativado.");
}

/* ============================ Pacotes (catálogo) ============================ */

const PlanSchema = z.object({
  id,
  name: z.string().trim().min(3, "Dê um nome ao pacote"),
  serviceId: z.string().min(1, "Escolha o serviço"),
  sessions: z.coerce.number().int().min(1, "Mínimo de 1 sessão").max(500),
  price,
  validityDays: z.string().optional().transform((v) => (v && Number(v) > 0 ? Math.round(Number(v)) : null)),
});

export async function savePlan(_prev: SetupState, form: FormData): Promise<SetupState> {
  const admin = await requireUser("setup:write");
  const parsed = PlanSchema.safeParse(fields(form));
  if (!parsed.success) return { ok: false, message: firstError(parsed.error) };
  const { id: pid, price: p, ...rest } = parsed.data;
  const data = { ...rest, priceCents: Math.round(p * 100) };
  if (!pid) {
    const plan = await db.packagePlan.create({ data });
    await audit(admin.id, "criar", "PackagePlan", plan.id, data);
    return done("Pacote criado. Ele aparece para escolher ao abrir um pacote na ficha do paciente.");
  }
  const before = await db.packagePlan.findUnique({ where: { id: pid } });
  if (!before) return { ok: false, message: "Pacote não encontrado." };
  await db.packagePlan.update({ where: { id: pid }, data });
  await audit(admin.id, "editar", "PackagePlan", pid, changes(before, data, ["name", "serviceId", "sessions", "priceCents", "validityDays"]));
  return done("Alterações salvas. Pacotes já abertos para pacientes não mudam.");
}

export async function togglePlan(pid: string): Promise<SetupState> {
  const admin = await requireUser("setup:write");
  const p = await db.packagePlan.findUnique({ where: { id: pid } });
  if (!p) return { ok: false, message: "Pacote não encontrado." };
  await db.packagePlan.update({ where: { id: pid }, data: { active: !p.active } });
  await audit(admin.id, p.active ? "desativar" : "reativar", "PackagePlan", pid, { active: { de: p.active, para: !p.active } });
  return done(p.active ? "Pacote desativado." : "Pacote reativado.");
}

/* ============================ Convênios ============================ */

const days = z.string().optional().transform((v) => (v?.trim() ? Number(v) : null)).pipe(z.number({ message: "Prazo inválido" }).int("Prazo inválido").min(1, "Prazo inválido").max(730, "Prazo de até 730 dias").nullable());
const yes = z.string().optional().transform((v) => v === "sim");
const InsuranceSchema = z.object({
  id, name: z.string().trim().min(2, "Informe o nome da operadora"), ansCode: optText,
  // Regras do contrato
  requiresGuide: yes, requiresAuthorization: yes, requiresCard: yes,
  authorizationValidityDays: days, billingDeadlineDays: days, paymentTermDays: days,
  requiredDocuments: z.string().optional().transform((v) => (v ?? "").split(/\r?\n/).map((x) => x.trim()).filter(Boolean)),
  contractNotes: optText,
});

export async function saveInsurance(_prev: SetupState, form: FormData): Promise<SetupState> {
  const admin = await requireUser("setup:write");
  const parsed = InsuranceSchema.safeParse(fields(form));
  if (!parsed.success) return { ok: false, message: firstError(parsed.error) };
  const { id: iid, name, ansCode, contractNotes, ...rules } = parsed.data;
  const data = { name, ansCode };
  const contract = { ...rules, notes: contractNotes };
  try {
    if (!iid) {
      const p = await db.insuranceProvider.create({ data: { ...data, contract: { create: contract } } });
      await audit(admin.id, "criar", "InsuranceProvider", p.id, { ...data, contrato: contract });
      return done("Convênio criado. Agora preencha os valores dele em Tabela de preços.");
    }
    const before = await db.insuranceProvider.findUniqueOrThrow({ where: { id: iid }, include: { contract: true } });
    await db.insuranceProvider.update({ where: { id: iid }, data: { ...data, contract: { upsert: { create: contract, update: contract } } } });
    const flat = (c: typeof contract) => ({ ...c, requiredDocuments: c.requiredDocuments.join("; ") });
    const old = before.contract ?? { requiresGuide: false, requiresAuthorization: false, requiresCard: true, authorizationValidityDays: null, billingDeadlineDays: null, paymentTermDays: null, requiredDocuments: [], notes: null };
    await audit(admin.id, "editar", "InsuranceProvider", iid, {
      ...changes(before, data, ["name", "ansCode"]),
      ...changes(flat(old), flat(contract), ["requiresGuide", "requiresAuthorization", "requiresCard", "authorizationValidityDays", "billingDeadlineDays", "paymentTermDays", "requiredDocuments", "notes"]),
    });
    return done("Alterações salvas.");
  } catch (err) {
    if (isUnique(err)) return { ok: false, message: "Já existe um convênio com este nome." };
    throw err;
  }
}

/* ============================ Tabela de preços ============================ */

/**
 * Salva a tabela inteira de um convênio (ou do particular, com insuranceId vazio).
 * Campos por serviço: preco-<id>, duracao-<id>, codigo-<id>, autorizacao-<id>, maximo-<id>.
 * Preço vazio no convênio = serviço fora da tabela. Atendimentos já marcados mantêm o valor original.
 */
export async function savePriceTable(_prev: SetupState, form: FormData): Promise<SetupState> {
  const admin = await requireUser("setup:write");
  const insuranceId = String(form.get("insuranceId") ?? "");
  const get = (k: string) => String(form.get(k) ?? "").trim();
  const int = (v: string) => (v ? Number(v) : null);
  const [services, insurance, rows] = await Promise.all([
    db.service.findMany({ where: { active: true } }),
    insuranceId ? db.insuranceProvider.findUnique({ where: { id: insuranceId } }) : null,
    insuranceId ? db.insurancePrice.findMany({ where: { insuranceId } }) : [],
  ]);
  if (insuranceId && !insurance) return { ok: false, message: "Convênio não encontrado." };

  const diff: Record<string, { de: string | null; para: string | null }> = {};
  const writes: Prisma.PrismaPromise<unknown>[] = [];
  for (const s of services) {
    if (!form.has(`preco-${s.id}`)) continue;
    const rawPrice = get(`preco-${s.id}`);
    const value = parseMoney(rawPrice);
    const durationMin = int(get(`duracao-${s.id}`));
    const maxSessions = int(get(`maximo-${s.id}`));
    if (!Number.isFinite(value) || value < 0) return { ok: false, message: `Preço inválido em ${s.name}.` };
    if (durationMin !== null && (!Number.isInteger(durationMin) || durationMin < 5 || durationMin > 480)) return { ok: false, message: `Duração inválida em ${s.name}: de 5 a 480 minutos.` };
    if (maxSessions !== null && (!Number.isInteger(maxSessions) || maxSessions < 1)) return { ok: false, message: `Máximo de sessões inválido em ${s.name}.` };
    const priceCents = Math.round(value * 100);
    const text = (p: { priceCents: number; durationMin: number | null }) => `R$ ${(p.priceCents / 100).toFixed(2).replace(".", ",")}${p.durationMin ? `, ${p.durationMin} min` : ""}`;

    if (!insuranceId) {
      if (!rawPrice) return { ok: false, message: `Informe o preço particular de ${s.name}.` };
      const next = { priceCents, durationMin: s.kind === "PRODUTO" ? s.durationMin : (durationMin ?? s.durationMin) };
      if (next.priceCents === s.priceCents && next.durationMin === s.durationMin) continue;
      diff[s.name] = { de: text(s), para: text(next) };
      writes.push(db.service.update({ where: { id: s.id }, data: next }));
      continue;
    }
    const before = rows.find((x) => x.serviceId === s.id);
    if (!rawPrice) {
      if (!before?.active) continue;
      diff[s.name] = { de: text(before), para: null };
      writes.push(db.insurancePrice.update({ where: { id: before.id }, data: { active: false } }));
      continue;
    }
    const auth = get(`autorizacao-${s.id}`);
    const next = {
      priceCents, durationMin, maxSessions, active: true,
      procedureCode: get(`codigo-${s.id}`) || null,
      requiresAuthorization: auth === "sim" ? true : auth === "nao" ? false : null,
    };
    const same = before && (Object.keys(next) as (keyof typeof next)[]).every((k) => before[k] === next[k]);
    if (same) continue;
    diff[s.name] = { de: before?.active ? text(before) : null, para: text(next) };
    writes.push(db.insurancePrice.upsert({
      where: { insuranceId_serviceId: { insuranceId, serviceId: s.id } },
      create: { insuranceId, serviceId: s.id, ...next }, update: next,
    }));
  }
  if (!writes.length) return { ok: true, message: "Nada mudou." };
  await db.$transaction(writes);
  await audit(admin.id, "editar_precos", "InsuranceProvider", insuranceId || null, { tabela: insurance?.name ?? "Particular", ...diff });
  return done(`Tabela de ${insurance?.name ?? "particular"} salva: ${writes.length} serviço(s) alterado(s). Vale para os próximos agendamentos.`);
}

/* ============================ Agenda e alertas ============================ */

const LABEL: Record<keyof OperationSettings, string> = {
  yellowAt: "Amarelo", redAt: "Vermelho", absenceLimit: "Falta recorrente", absenceDays: "Contando os últimos dias", autoAbsenceHours: "Falta automática",
};

export async function saveOperationSettings(_prev: SetupState, form: FormData): Promise<SetupState> {
  const admin = await requireUser("setup:write");
  const before = await getOperationSettings();
  const next = { ...before };
  for (const [name, def] of Object.entries(OPERATION_KEYS) as [keyof OperationSettings, { min: number; max: number }][]) {
    const raw = String(form.get(name) ?? "").trim();
    const n = Number(raw);
    if (!raw || !Number.isInteger(n) || n < def.min || n > def.max) return { ok: false, message: `Use um número de ${def.min} a ${def.max} em "${LABEL[name]}".` };
    next[name] = n;
  }
  if (next.redAt >= next.yellowAt) return { ok: false, message: "O limite do amarelo precisa ser maior que o do vermelho." };
  const names = Object.keys(OPERATION_KEYS) as (keyof OperationSettings)[];
  for (const n of names) if (next[n] !== before[n]) await setSetting(OPERATION_KEYS[n].key, String(next[n]));
  await audit(admin.id, "editar", "Setting", "operacao", changes(before, next, names));
  revalidatePath("/", "layout");
  return done("Limites salvos.");
}

export async function toggleInsurance(iid: string): Promise<SetupState> {
  const admin = await requireUser("setup:write");
  const p = await db.insuranceProvider.findUnique({ where: { id: iid } });
  if (!p) return { ok: false, message: "Convênio não encontrado." };
  await db.insuranceProvider.update({ where: { id: iid }, data: { active: !p.active } });
  await audit(admin.id, p.active ? "desativar" : "reativar", "InsuranceProvider", iid, { active: { de: p.active, para: !p.active } });
  return done(p.active ? "Convênio desativado." : "Convênio reativado.");
}

/* ============================ Especialidades ============================ */

const SpecialtySchema = z.object({ id, name: z.string().trim().min(2, "Informe o nome"), color });

export async function saveSpecialty(_prev: SetupState, form: FormData): Promise<SetupState> {
  const admin = await requireUser("setup:write");
  const parsed = SpecialtySchema.safeParse(fields(form));
  if (!parsed.success) return { ok: false, message: firstError(parsed.error) };
  const { id: sid, ...data } = parsed.data;
  try {
    if (!sid) {
      const s = await db.specialty.create({ data });
      await audit(admin.id, "criar", "Specialty", s.id, data);
      return done("Especialidade criada.");
    }
    const before = await db.specialty.findUniqueOrThrow({ where: { id: sid } });
    await db.specialty.update({ where: { id: sid }, data });
    await audit(admin.id, "editar", "Specialty", sid, changes(before, data, ["name", "color"]));
    return done("Alterações salvas.");
  } catch (err) {
    if (isUnique(err)) return { ok: false, message: "Já existe uma especialidade com este nome." };
    throw err;
  }
}

export async function toggleSpecialty(sid: string): Promise<SetupState> {
  const admin = await requireUser("setup:write");
  const s = await db.specialty.findUnique({ where: { id: sid } });
  if (!s) return { ok: false, message: "Especialidade não encontrada." };
  await db.specialty.update({ where: { id: sid }, data: { active: !s.active } });
  await audit(admin.id, s.active ? "desativar" : "reativar", "Specialty", sid, { active: { de: s.active, para: !s.active } });
  return done(s.active ? "Especialidade desativada." : "Especialidade reativada.");
}

/* ============================ Mensagens de WhatsApp ============================ */

const TemplateSchema = z.object({
  id,
  name: z.string().trim().min(3, "Dê um nome ao modelo"),
  body: z.string().trim().min(10, "Escreva o texto da mensagem").max(1500, "Mensagem muito longa"),
});

export async function saveTemplate(_prev: SetupState, form: FormData): Promise<SetupState> {
  const admin = await requireUser("setup:write");
  const parsed = TemplateSchema.safeParse(fields(form));
  if (!parsed.success) return { ok: false, message: firstError(parsed.error) };
  const { id: tid, ...data } = parsed.data;
  if (!tid) {
    const t = await db.messageTemplate.create({ data: { ...data, key: `modelo-${crypto.randomBytes(4).toString("hex")}` } });
    await audit(admin.id, "criar", "MessageTemplate", t.id, data);
    return done("Modelo criado.");
  }
  const before = await db.messageTemplate.findUnique({ where: { id: tid } });
  if (!before) return { ok: false, message: "Modelo não encontrado." };
  await db.messageTemplate.update({ where: { id: tid }, data });
  await audit(admin.id, "editar", "MessageTemplate", tid, changes(before, data, ["name", "body"]));
  return done("Modelo salvo.");
}

export async function toggleTemplate(tid: string): Promise<SetupState> {
  const admin = await requireUser("setup:write");
  const t = await db.messageTemplate.findUnique({ where: { id: tid } });
  if (!t) return { ok: false, message: "Modelo não encontrado." };
  await db.messageTemplate.update({ where: { id: tid }, data: { active: !t.active } });
  await audit(admin.id, t.active ? "desativar" : "reativar", "MessageTemplate", tid, { active: { de: t.active, para: !t.active } });
  return done(t.active ? "Modelo desativado." : "Modelo reativado.");
}

/** Como o botão WhatsApp abre a conversa: aplicativo (wa.me) ou WhatsApp Web numa aba fixa. */
export async function saveWhatsAppMode(_prev: SetupState, form: FormData): Promise<SetupState> {
  const admin = await requireUser("setup:write");
  const mode = form.get("modo") === "web" ? "web" : "app";
  const before = await getWhatsAppMode();
  if (before === mode) return { ok: true, message: "Nada mudou." };
  await setSetting("whatsapp.modo", mode);
  await audit(admin.id, "editar", "Setting", "whatsapp.modo", { modo: { de: before, para: mode } });
  revalidatePath("/", "layout");
  return done(mode === "web" ? "Pronto: no computador, o botão abre o WhatsApp Web." : "Pronto: o botão abre o aplicativo do WhatsApp.");
}
