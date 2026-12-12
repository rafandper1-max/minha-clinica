/**
 * Importação de pacientes, histórico e agenda a partir de planilha.
 * analyze(): valida tudo e mostra o que vai acontecer, sem gravar nada.
 * commit(): grava só as linhas válidas; cada atendimento é gravado separado, então um
 * conflito de horário numa linha não impede as outras.
 */
import type { AppointmentStatus, Prisma } from "@prisma/client";
import { db } from "../db";
import { cleanCpf, formatCpf, isValidCpf } from "../cpf";
import { formatPhone, normalizeContact } from "../contacts";
import { spDateTime, todaySP } from "../format";
import { conflictFromError } from "../scheduling";
import { matchByName, normName, parseDate, parseMoney, parseStatus, parseTime, text } from "./normalize";
import type { ReadResult } from "./workbook";

export type RowIssue = { sheet: "Pacientes" | "Atendimentos"; row: number; label: string; errors: string[]; warnings: string[] };

type PatientPlan = {
  row: number;
  key: string; // como achar este paciente na aba de atendimentos
  existingId?: string;
  data?: Prisma.PatientCreateInput;
  name: string;
  cpf: string | null;
  code: string | null;
};

type ApptPlan = {
  row: number;
  patientRef: { id?: string; planKey?: string };
  professionalId: string;
  serviceId: string;
  roomId: string | null;
  insuranceId: string | null;
  startsAt: Date;
  durationMin: number;
  priceCents: number;
  status: AppointmentStatus;
  notes: string | null;
};

export type Analysis = {
  patients: { toCreate: number; existing: number; invalid: number };
  appointments: { history: number; future: number; invalid: number; byStatus: Record<string, number> };
  issues: RowIssue[];
  warnings: string[];
  preview: { patients: { row: number; name: string; cpf: string; phone: string; action: string }[]; appointments: { row: number; date: string; time: string; patient: string; professional: string; service: string; status: string }[] };
};

type Plans = { analysis: Analysis; patientPlans: PatientPlan[]; apptPlans: ApptPlan[] };

const STATUS_PT: Record<AppointmentStatus, string> = {
  AGENDADO: "Agendado", CONFIRMADO: "Confirmado", REALIZADO: "Realizado", FALTOU: "Faltou", CANCELADO: "Cancelado", REAGENDADO: "Reagendado",
};

export async function analyze(input: ReadResult): Promise<Plans> {
  const issues: RowIssue[] = [];
  const [professionals, services, rooms, insurances, patientsDb] = await Promise.all([
    db.professional.findMany({ where: { active: true }, include: { specialty: true } }),
    db.service.findMany({ where: { active: true } }),
    db.room.findMany({ where: { active: true } }),
    db.insuranceProvider.findMany({ where: { active: true } }),
    db.patient.findMany({ select: { id: true, name: true, cpf: true, legacyCode: true, birthDate: true } }),
  ]);
  const byCpf = new Map(patientsDb.filter((p) => p.cpf).map((p) => [p.cpf!, p]));
  const byCode = new Map(patientsDb.filter((p) => p.legacyCode).map((p) => [p.legacyCode!, p]));

  /* ---------- Pacientes ---------- */
  const patientPlans: PatientPlan[] = [];
  const seenCpf = new Map<string, number>();
  const seenCode = new Map<string, number>();
  let invalidPatients = 0;
  for (const { row, values: v } of input.patients) {
    const errors: string[] = [];
    const warnings: string[] = [];
    const name = text(v.nome);
    if (name.length < 3) errors.push("Nome ausente ou muito curto");
    const cpfRaw = text(v.cpf);
    const cpf = cpfRaw ? cleanCpf(cpfRaw) : null;
    if (cpf && !isValidCpf(cpf)) errors.push(`CPF inválido (${cpfRaw})`);
    const code = text(v.codigo) || null;
    const birth = v.nascimento ? parseDate(v.nascimento) : null;
    if (v.nascimento && text(v.nascimento) && !birth) errors.push(`Data de nascimento inválida (${text(v.nascimento)})`);
    if (birth && birth > todaySP()) errors.push("Data de nascimento no futuro");
    const respCpfRaw = text(v.respCpf);
    if (respCpfRaw && !isValidCpf(respCpfRaw)) errors.push(`CPF do responsável inválido (${respCpfRaw})`);
    const validade = v.validade ? parseDate(v.validade) : null;
    if (text(v.validade) && !validade) errors.push(`Validade da carteirinha inválida (${text(v.validade)})`);

    let insuranceId: string | null = null;
    const conv = text(v.convenio);
    if (conv) {
      const m = matchByName(insurances, conv, "Convênio");
      if ("error" in m) errors.push(m.error);
      else insuranceId = m.id;
    }
    const isParticular = /^particular$/i.test(normName(conv));
    if (insuranceId && !isParticular && !text(v.carteirinha)) warnings.push("Convênio sem nº da carteirinha: o convênio não será vinculado");

    if (cpf && seenCpf.has(cpf)) errors.push(`CPF repetido na planilha (também na linha ${seenCpf.get(cpf)})`);
    if (code && seenCode.has(code)) errors.push(`Código repetido na planilha (também na linha ${seenCode.get(code)})`);
    if (cpf) seenCpf.set(cpf, row);
    if (code) seenCode.set(code, row);

    // Sem CPF nem código: considera o mesmo paciente quem tem o mesmo nome e a mesma data de nascimento
    const sameNameBirth = !cpf && !code && name
      ? patientsDb.find((x) => normName(x.name) === normName(name) && (x.birthDate?.toISOString().slice(0, 10) ?? null) === birth)
      : undefined;
    const existing = (cpf && byCpf.get(cpf)) || (code && byCode.get(code)) || sameNameBirth || undefined;
    if (existing) warnings.push(`Já cadastrado como "${existing.name}": não será duplicado`);

    if (errors.length) {
      invalidPatients++;
      issues.push({ sheet: "Pacientes", row, label: name || "(sem nome)", errors, warnings });
      continue;
    }
    if (warnings.length) issues.push({ sheet: "Pacientes", row, label: name, errors, warnings });

    const contacts = (
      [
        ["TELEFONE", v.telefone], ["WHATSAPP", v.whatsapp], ["INSTAGRAM", v.instagram], ["EMAIL", v.email],
      ] as const
    )
      .filter(([, val]) => text(val))
      .map(([kind, val]) => ({ kind, value: normalizeContact(kind, text(val)) }));
    const respNome = text(v.respNome);
    patientPlans.push({
      row,
      key: `row:${row}`,
      existingId: existing?.id,
      name,
      cpf,
      code,
      data: existing
        ? undefined
        : {
            name,
            cpf,
            legacyCode: code,
            rg: text(v.rg) || null,
            birthDate: birth ? new Date(birth) : null,
            email: text(v.email).toLowerCase() || null,
            address: text(v.endereco) || null,
            alerts: text(v.alerta) || null,
            notes: text(v.obs) || null,
            contacts: contacts.length ? { create: contacts } : undefined,
            guardians: respNome
              ? {
                  create: [{
                    name: respNome,
                    relation: text(v.respParentesco) || null,
                    cpf: respCpfRaw ? cleanCpf(respCpfRaw) : null,
                    phone: text(v.respTelefone) ? normalizeContact("TELEFONE", text(v.respTelefone)) : null,
                    isLegal: true,
                  }],
                }
              : undefined,
            insurances:
              insuranceId && text(v.carteirinha)
                ? { create: [{ provider: { connect: { id: insuranceId } }, cardNumber: text(v.carteirinha), plan: text(v.plano) || null, validUntil: validade ? new Date(validade) : null }] }
                : undefined,
          },
    });
  }

  /* ---------- Atendimentos ---------- */
  // Pacientes que podem ser citados: os do banco e os que serão criados por esta planilha
  type Candidate = { ref: { id?: string; planKey?: string }; name: string; cpf: string | null; code: string | null };
  const candidates: Candidate[] = [
    ...patientsDb.map((p) => ({ ref: { id: p.id }, name: p.name, cpf: p.cpf, code: p.legacyCode })),
    ...patientPlans.filter((p) => !p.existingId).map((p) => ({ ref: { planKey: p.key }, name: p.name, cpf: p.cpf, code: p.code })),
  ];
  const findPatient = (v: Record<string, unknown>): { ref: Candidate["ref"]; name: string } | { error: string } => {
    const code = text(v.codigo);
    const cpfRaw = text(v.cpf);
    const name = text(v.paciente);
    if (code) {
      const c = candidates.find((x) => x.code === code);
      if (c) return { ref: c.ref, name: c.name };
    }
    if (cpfRaw) {
      const cpf = cleanCpf(cpfRaw);
      const c = candidates.find((x) => x.cpf === cpf);
      if (c) return { ref: c.ref, name: c.name };
    }
    const n = normName(name);
    if (!n) return { error: "Paciente não informado" };
    const same = candidates.filter((x) => normName(x.name) === n);
    if (same.length === 1) return { ref: same[0].ref, name: same[0].name };
    if (same.length > 1) return { error: `Há ${same.length} pacientes chamados "${name}": informe o CPF ou o código` };
    return { error: `Paciente "${name}" não encontrado (cadastre-o na aba Pacientes)` };
  };

  const apptPlans: ApptPlan[] = [];
  const today = todaySP();
  const byStatus: Record<string, number> = {};
  let history = 0;
  let future = 0;
  let invalidAppts = 0;
  const seen = new Map<string, number>();
  for (const { row, values: v } of input.appointments) {
    const errors: string[] = [];
    const warnings: string[] = [];
    const p = findPatient(v);
    if ("error" in p) errors.push(p.error);
    const date = parseDate(v.data);
    if (!date) errors.push(text(v.data) ? `Data inválida (${text(v.data)})` : "Data não informada");
    const time = parseTime(v.hora);
    if (!time) errors.push(text(v.hora) ? `Hora inválida (${text(v.hora)})` : "Hora não informada");

    const prof = matchByName(professionals, text(v.profissional), "Profissional");
    if ("error" in prof) errors.push(prof.error);
    const svc = matchByName(services, text(v.servico), "Serviço");
    if ("error" in svc) errors.push(svc.error);
    let roomId: string | null = null;
    if (text(v.sala)) {
      const r = matchByName(rooms, text(v.sala), "Sala");
      if ("error" in r) errors.push(r.error);
      else roomId = r.id;
    }
    let insuranceId: string | null = null;
    if (text(v.convenio) && !/^particular$/i.test(normName(text(v.convenio)))) {
      const m = matchByName(insurances, text(v.convenio), "Convênio");
      if ("error" in m) errors.push(m.error);
      else insuranceId = m.id;
    }
    const isPast = !!date && date < today;
    const status = parseStatus(v.situacao, isPast);
    if (!status) errors.push(`Situação não reconhecida (${text(v.situacao)}). Use Agendado, Confirmado, Realizado, Faltou ou Cancelado`);
    if (status && !isPast && (status === "REALIZADO" || status === "FALTOU") && date && date > today) {
      errors.push(`Situação "${STATUS_PT[status]}" numa data futura`);
    }
    const price = text(v.valor) ? parseMoney(v.valor) : null;
    if (text(v.valor) && price === null) errors.push(`Valor inválido (${text(v.valor)})`);

    const service = "id" in svc ? services.find((s) => s.id === svc.id) : undefined;
    const label = `${text(v.paciente) || "(sem paciente)"} · ${text(v.data)} ${text(v.hora)}`;
    if (!errors.length) {
      const dupKey = `${JSON.stringify("ref" in p ? p.ref : "")}|${"id" in prof ? prof.id : ""}|${date} ${time}`;
      if (seen.has(dupKey)) errors.push(`Atendimento repetido na planilha (também na linha ${seen.get(dupKey)})`);
      else seen.set(dupKey, row);
    }
    if (errors.length) {
      invalidAppts++;
      issues.push({ sheet: "Atendimentos", row, label, errors, warnings });
      continue;
    }
    if (warnings.length) issues.push({ sheet: "Atendimentos", row, label, errors, warnings });
    if (isPast) history++;
    else future++;
    byStatus[STATUS_PT[status!]] = (byStatus[STATUS_PT[status!]] ?? 0) + 1;
    apptPlans.push({
      row,
      patientRef: (p as { ref: Candidate["ref"] }).ref,
      professionalId: (prof as { id: string }).id,
      serviceId: service!.id,
      roomId,
      insuranceId,
      startsAt: spDateTime(date!, time!),
      durationMin: service!.durationMin,
      priceCents: price ?? service!.priceCents,
      status: status!,
      notes: text(v.obs) || null,
    });
  }

  const nameOf = (ref: Candidate["ref"]) => candidates.find((c) => c.ref.id === ref.id && c.ref.planKey === ref.planKey)?.name ?? "";
  const profName = new Map(professionals.map((x) => [x.id, x.name]));
  const svcName = new Map(services.map((x) => [x.id, x.name]));
  const analysis: Analysis = {
    patients: { toCreate: patientPlans.filter((p) => !p.existingId).length, existing: patientPlans.filter((p) => p.existingId).length, invalid: invalidPatients },
    appointments: { history, future, invalid: invalidAppts, byStatus },
    issues: issues.sort((a, b) => (a.sheet === b.sheet ? a.row - b.row : a.sheet === "Pacientes" ? -1 : 1)),
    warnings: input.warnings,
    preview: {
      patients: patientPlans.slice(0, 15).map((p) => {
        const contacts = (p.data?.contacts as { create?: { value: string }[] } | undefined)?.create ?? [];
        const c0 = (contacts as { kind?: string; value: string }[])[0];
        const phone = c0 ? (c0.kind === "TELEFONE" || c0.kind === "WHATSAPP" ? formatPhone(c0.value) : c0.value) : "";
        return { row: p.row, name: p.name, cpf: p.cpf ? formatCpf(p.cpf) : "", phone, action: p.existingId ? "já existe" : "novo" };
      }),
      appointments: apptPlans.slice(0, 15).map((a) => {
        const iso = new Date(a.startsAt.getTime() - 3 * 3600_000).toISOString();
        return {
          row: a.row, date: `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`, time: iso.slice(11, 16),
          patient: nameOf(a.patientRef), professional: profName.get(a.professionalId) ?? "", service: svcName.get(a.serviceId) ?? "", status: STATUS_PT[a.status],
        };
      }),
    },
  };
  return { analysis, patientPlans, apptPlans };
}

export type CommitResult = {
  patientsCreated: number;
  patientsExisting: number;
  appointmentsCreated: number;
  appointmentsSkipped: number; // já existiam (arquivo enviado de novo)
  issues: RowIssue[];
};

export async function commit(plans: Plans): Promise<CommitResult> {
  const issues = [...plans.analysis.issues.filter((i) => i.errors.length)];
  const created = new Map<string, string>();
  let patientsCreated = 0;
  for (const p of plans.patientPlans) {
    if (p.existingId || !p.data) continue;
    try {
      const np = await db.patient.create({ data: p.data, select: { id: true } });
      created.set(p.key, np.id);
      patientsCreated++;
    } catch (err) {
      issues.push({ sheet: "Pacientes", row: p.row, label: p.name, errors: [`Não foi possível gravar: ${err instanceof Error ? err.message.split("\n").pop() : String(err)}`], warnings: [] });
    }
  }

  const rooms = await db.room.findMany({ where: { active: true }, orderBy: { name: "asc" } });
  let appointmentsCreated = 0;
  let appointmentsSkipped = 0;
  for (const a of plans.apptPlans) {
    const patientId = a.patientRef.id ?? (a.patientRef.planKey ? created.get(a.patientRef.planKey) : undefined);
    if (!patientId) {
      issues.push({ sheet: "Atendimentos", row: a.row, label: "", errors: ["O paciente desta linha não pôde ser cadastrado"], warnings: [] });
      continue;
    }
    const endsAt = new Date(a.startsAt.getTime() + a.durationMin * 60_000);
    const dup = await db.appointment.findFirst({ where: { patientId, professionalId: a.professionalId, startsAt: a.startsAt } });
    if (dup) {
      appointmentsSkipped++;
      continue;
    }
    const occupies = a.status !== "CANCELADO";
    let roomId = a.roomId;
    if (!roomId) {
      // Sem sala na planilha: usa a primeira sala livre no horário
      for (const r of rooms) {
        const busy = occupies && (await db.appointment.count({
          where: { roomId: r.id, status: { notIn: ["CANCELADO", "REAGENDADO"] }, startsAt: { lt: endsAt }, endsAt: { gt: a.startsAt } },
        }));
        if (!busy) { roomId = r.id; break; }
      }
      if (!roomId) {
        issues.push({ sheet: "Atendimentos", row: a.row, label: "", errors: ["Nenhuma sala livre neste horário"], warnings: [] });
        continue;
      }
    }
    try {
      await db.$transaction([
        db.appointment.create({
          data: {
            patientId, professionalId: a.professionalId, serviceId: a.serviceId, roomId, insuranceId: a.insuranceId,
            startsAt: a.startsAt, endsAt, status: a.status, priceCents: a.priceCents, notes: a.notes,
            ...(a.status === "REALIZADO" ? { arrivedAt: a.startsAt, startedAt: a.startsAt, finishedAt: endsAt } : {}),
          },
        }),
        db.careAssignment.upsert({
          where: { patientId_professionalId: { patientId, professionalId: a.professionalId } },
          create: { patientId, professionalId: a.professionalId },
          update: {},
        }),
      ]);
      appointmentsCreated++;
    } catch (err) {
      const c = conflictFromError(err, a.startsAt);
      issues.push({
        sheet: "Atendimentos", row: a.row, label: "",
        errors: [c ? `Conflito de horário: ${c.which} já ocupado(a)` : `Não foi possível gravar: ${err instanceof Error ? err.message.split("\n").pop() : String(err)}`],
        warnings: [],
      });
    }
  }
  return {
    patientsCreated,
    patientsExisting: plans.analysis.patients.existing,
    appointmentsCreated,
    appointmentsSkipped,
    issues: issues.sort((a, b) => (a.sheet === b.sheet ? a.row - b.row : a.sheet === "Pacientes" ? -1 : 1)),
  };
}
