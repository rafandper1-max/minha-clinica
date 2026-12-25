import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { Prisma } from "@prisma/client";
import { db } from "./db";
import { can, canSchedule, type Capability } from "./permissions";
import { SESSION_COOKIE, verifySession } from "./session";

export async function currentUser() {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const userId = await verifySession(token);
  if (!userId) return null;
  const user = await db.user.findUnique({ where: { id: userId }, include: { professional: true } });
  return user?.active ? user : null;
}

export type CurrentUser = NonNullable<Awaited<ReturnType<typeof currentUser>>>;

export async function requireUser(capability?: Capability): Promise<CurrentUser> {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (capability && !can(user.role, capability)) redirect("/?negado=1");
  return user;
}

/**
 * Quem mexe na agenda. ownProfessionalId preenchido = só pode agir na própria agenda;
 * null = secretária, administrador ou proprietário, que agem em todas.
 */
export async function requireScheduler(): Promise<{ user: CurrentUser; ownProfessionalId: string | null }> {
  const user = await requireUser();
  if (!canSchedule(user.role)) redirect("/?negado=1");
  if (can(user.role, "schedule:write")) return { user, ownProfessionalId: null };
  if (!user.professional?.active) redirect("/?negado=1");
  return { user, ownProfessionalId: user.professional.id };
}

/** Filtro de pacientes visíveis: profissionais só veem pacientes vinculados a eles. */
export function patientScope(user: CurrentUser): Prisma.PatientWhereInput {
  if (can(user.role, "patients:read-all")) return {};
  if (!user.professional) return { id: "__nenhum__" };
  return { careTeam: { some: { professionalId: user.professional.id } } };
}

/** Filtro de atendimentos visíveis. */
export function appointmentScope(user: CurrentUser): Prisma.AppointmentWhereInput {
  if (can(user.role, "patients:read-all")) return {};
  if (!user.professional) return { id: "__nenhum__" };
  return { professionalId: user.professional.id };
}
