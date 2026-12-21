import type { AppointmentStatus } from "@prisma/client";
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
  confirmLink: string; // link público para o paciente confirmar ou pedir remarcação
  patientReply: "CONFIRMOU" | "REMARCAR" | null;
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
    /** Pacotes/autorizações ativos com sessões livres, de todos os pacientes visíveis */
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
