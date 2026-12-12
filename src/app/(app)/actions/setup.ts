"use server";
import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { Role } from "@prisma/client";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { requireUser } from "@/lib/auth";

export type SetupState = { ok: boolean; message: string } | null;

const UserSchema = z.object({
  name: z.string().trim().min(3),
  email: z.string().trim().toLowerCase().email(),
  role: z.enum(["PROPRIETARIO", "ADMINISTRADOR", "SECRETARIA", "PSICOLOGO", "FONOAUDIOLOGO", "FINANCEIRO", "AUDITORIA"]),
  councilNumber: z.string().trim().optional(),
  specialtyId: z.string().optional(),
  color: z.string().optional(),
});

/** Cria um usuário; psicólogos e fonoaudiólogos também viram profissionais na agenda. */
export async function createUser(_prev: SetupState, form: FormData): Promise<SetupState> {
  const admin = await requireUser("users:manage");
  const parsed = UserSchema.safeParse(Object.fromEntries(form.entries()));
  if (!parsed.success) return { ok: false, message: "Preencha nome, e-mail e perfil." };
  const u = parsed.data;
  if (u.role === "PROPRIETARIO" && admin.role !== "PROPRIETARIO") return { ok: false, message: "Só o proprietário cria outro proprietário." };
  if (await db.user.findUnique({ where: { email: u.email } })) return { ok: false, message: "E-mail já cadastrado." };
  const isPro = u.role === "PSICOLOGO" || u.role === "FONOAUDIOLOGO";
  if (isPro && (!u.specialtyId || !u.councilNumber)) return { ok: false, message: "Profissional precisa de especialidade e número do conselho." };
  const temp = crypto.randomBytes(6).toString("base64url");
  const user = await db.user.create({
    data: {
      name: u.name, email: u.email, role: u.role as Role, passwordHash: await bcrypt.hash(temp, 12),
      professional: isPro
        ? { create: { name: u.name, council: u.role === "PSICOLOGO" ? "CRP" : "CRFA", councilNumber: u.councilNumber!, specialtyId: u.specialtyId!, color: u.color || "#2EAAF5" } }
        : undefined,
    },
  });
  await audit(admin.id, "criar", "User", user.id, { role: u.role });
  revalidatePath("/configuracoes");
  return { ok: true, message: `Usuário criado. Senha provisória: ${temp} (anote e entregue à pessoa).` };
}

export async function toggleUser(form: FormData) {
  const admin = await requireUser("users:manage");
  const id = String(form.get("id"));
  if (id === admin.id) return;
  const u = await db.user.findUnique({ where: { id } });
  if (!u || (u.role === "PROPRIETARIO" && admin.role !== "PROPRIETARIO")) return;
  await db.user.update({ where: { id }, data: { active: !u.active } });
  await audit(admin.id, u.active ? "desativar" : "ativar", "User", id);
  revalidatePath("/configuracoes");
}

export async function addRoom(form: FormData) {
  const admin = await requireUser("setup:write");
  const name = String(form.get("name") ?? "").trim();
  if (!name) return;
  const room = await db.room.upsert({ where: { name }, create: { name }, update: { active: true } });
  await audit(admin.id, "criar", "Room", room.id);
  revalidatePath("/configuracoes");
}

export async function addInsurance(form: FormData) {
  const admin = await requireUser("setup:write");
  const name = String(form.get("name") ?? "").trim();
  if (!name) return;
  const p = await db.insuranceProvider.upsert({ where: { name }, create: { name, ansCode: String(form.get("ansCode") ?? "") || null }, update: {} });
  await audit(admin.id, "criar", "InsuranceProvider", p.id);
  revalidatePath("/configuracoes");
}

export async function addService(form: FormData) {
  const admin = await requireUser("setup:write");
  const s = z.object({
    name: z.string().trim().min(2), specialtyId: z.string().min(1),
    durationMin: z.coerce.number().int().positive(), price: z.coerce.number().nonnegative(),
    tussCode: z.string().optional(),
  }).safeParse(Object.fromEntries(form.entries()));
  if (!s.success) return;
  const svc = await db.service.create({
    data: { name: s.data.name, specialtyId: s.data.specialtyId, durationMin: s.data.durationMin, priceCents: Math.round(s.data.price * 100), tussCode: s.data.tussCode || null },
  });
  await audit(admin.id, "criar", "Service", svc.id);
  revalidatePath("/configuracoes");
}

export async function changePassword(_prev: SetupState, form: FormData): Promise<SetupState> {
  const user = await requireUser();
  const current = String(form.get("atual") ?? "");
  const next = String(form.get("nova") ?? "");
  if (next.length < 10) return { ok: false, message: "A nova senha precisa ter pelo menos 10 caracteres." };
  if (!(await bcrypt.compare(current, user.passwordHash))) return { ok: false, message: "Senha atual incorreta." };
  await db.user.update({ where: { id: user.id }, data: { passwordHash: await bcrypt.hash(next, 12) } });
  await audit(user.id, "trocar_senha", "User", user.id);
  return { ok: true, message: "Senha alterada." };
}
