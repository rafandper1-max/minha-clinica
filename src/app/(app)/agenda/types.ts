import type { AppointmentStatus } from "@prisma/client";
import type { PackageLight } from "@/lib/packages";
import type { CalendarView, ColorBy, GroupBy } from "@/lib/calendar";

/** Atendimento já convertido para a grade (datas e minutos no fuso de São Paulo). */
export type CalEvent = {
  id: string;
  date: string;
  startMin: number;
  endMin: number;
  status: AppointmentStatus;
  kind: "REGULAR" | "ENCAIXE";
  patientId: string;
  patientName: string;
  patientAlert: string | null;
  professionalId: string;
  professionalName: string;
  professionalColor: string;
  specialtyName: string;
  specialtyColor: string;
  roomId: string;
  roomName: string;
  serviceName: string;
  insuranceName: string | null;
  notes: string | null;
  arrivedAt: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  phone: string | null; // WhatsApp do paciente ou do responsável
  phoneTo: string | null; // nome do responsável, quando o número é dele
  seriesId: string | null; // agendamento recorrente
  packageLabel: string | null; // "Pacote 10 sessões · 3 de 10 usadas"
  packageLight: PackageLight | null;
  overbooked: boolean; // encaixe por cima de outro horário ou bloqueio
  overbookInfo: string | null; // "autorizado por Fulana: motivo"
  confirmation: string | null; // "21/12/2026 14:03 · Secretária (recepção) · Maria"
  notifyProfessional: string | null; // link do WhatsApp para avisar o profissional que o paciente chegou
  confirmLink: string; // link público para o paciente confirmar ou pedir remarcação
  patientReply: "CONFIRMOU" | "REMARCAR" | null;
};

/** Bloqueio de agenda, já convertido para a grade: um item por dia que ele cobre. */
export type CalBlock = {
  id: string;
  professionalId: string | null;
  roomId: string | null;
  who: string; // nome do profissional ou da sala, ou "Clínica toda"
  reason: string;
  startDate: string;
  startTime: string;
  endDate: string; // último dia coberto
  endTime: string;
  allDay: boolean;
  series: boolean;
  createdBy: string;
  updatedBy: string | null;
  days: { date: string; startMin: number; endMin: number }[];
};

export type PackageOpt = {
  id: string;
  patientId: string;
  serviceId: string;
  professionalId: string | null;
  insuranceId: string | null;
  label: string;
  available: number;
  total: number;
  expiresOn: string | null;
  light: PackageLight;
  expired: boolean;
};

export type Resource = { id: string; name: string; color?: string; sub?: string };
export type Opt = { id: string; name: string };

export type CalendarProps = {
  view: CalendarView;
  date: string;
  today: string;
  groupBy: GroupBy;
  colorBy: ColorBy;
  filterProf: string;
  filterRoom: string;
  showCancelled: boolean;
  days: string[];
  hours: { start: number; end: number; step: number; showSat: boolean; showSun: boolean };
  events: CalEvent[];
  blocks: CalBlock[];
  /** Jornada por profissional (ausente = horário da clínica): dia da semana → períodos */
  hoursByProfessional: Record<string, { weekday: number; startMin: number; endMin: number }[]>;
  /** Só pode agir na própria agenda (profissional) */
  ownOnly: boolean;
  professionals: Resource[];
  rooms: Resource[];
  specialties: Resource[];
  canWrite: boolean;
  canAttend: boolean;
  wa: { clinic: string; templates: { key: string; name: string; body: string }[] };
  /** Dados do formulário de novo agendamento (só para quem pode agendar). */
  form: null | {
    patients: (Opt & { hint?: string; phone?: string | null; phoneTo?: string | null })[];
    /** Pode cadastrar paciente novo direto no agendamento (nome + WhatsApp) */
    canCreatePatient?: boolean;
    services: (Opt & { durationMin: number; specialty: string })[];
    providers: Opt[];
    /** Encaixe: null = a própria pessoa autoriza; lista = quem pode ter autorizado (além do profissional da agenda) */
    overbookManagers: string[] | null;
    /** Pacotes/autorizações ativos de todos os pacientes visíveis, inclusive sem saldo (para alertar) */
    packages: PackageOpt[];
    preset?: {
      patientId?: string;
      professionalId?: string;
      roomId?: string;
      serviceId?: string;
      insuranceId?: string;
      compensatesId?: string;
      rescheduledFromId?: string;
      packageId?: string;
      label?: string;
    };
  };
};
