/**
 * Dados FICTÍCIOS para demonstração e treinamento: ~30 pacientes e 5 semanas de agenda
 * (as 2 semanas anteriores, a atual e as 2 seguintes), com todos os status da jornada.
 *
 *   npx tsx prisma/demo-data.ts            cria (ou recria) os dados fictícios
 *   npx tsx prisma/demo-data.ts --financeiro   só (re)cria o financeiro fictício de jan/2026 a mar/2027, sem mexer em pacientes nem na agenda
 *   npx tsx prisma/demo-data.ts --convenios   só (re)cria lotes, recebimentos e glosas fictícios dos convênios fictícios
 *   npx tsx prisma/demo-data.ts --limpar   apaga só os dados fictícios
 *
 * Tudo o que este script cria é marcado: pacientes com código "DEMO-…", profissionais e convênios
 * com "(fictício)" no nome. A limpeza apaga só o que tem essas marcas.
 * Segurança: se o banco já tiver pacientes reais, o script se recusa a rodar (use --forcar só se
 * tiver certeza de que é uma instalação de teste).
 */
import fs from "node:fs";
import path from "node:path";
import { PrismaClient, type AppointmentStatus, type Council, type PayModel, type Patient, type PatientInsurance, type Professional, type Room, type Service } from "@prisma/client";
import { ClientConfigSchema } from "../src/lib/client-config";
import { addDays, spDateTime, todaySP } from "../src/lib/format";
import { nextOpenDay, weekStart, weekday } from "../src/lib/calendar";
import { criarConvenios, limparConvenios } from "./demo-convenios";
import { criarFinanceiro, limparFinanceiro } from "./demo-finance";

const db = new PrismaClient();
const TAG = " (fictício)";
const CODE = "DEMO-";
const args = new Set(process.argv.slice(2));

// Sorteio com semente fixa: rodar de novo gera a mesma distribuição (com datas relativas a hoje)
let seed = 20261213;
const rnd = () => {
  seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const pick = <T,>(xs: T[]): T => xs[Math.floor(rnd() * xs.length)];

async function limpar() {
  await limparConvenios(db);
  await limparFinanceiro(db);
  const patients = await db.patient.findMany({ where: { legacyCode: { startsWith: CODE } }, select: { id: true } });
  const pros = await db.professional.findMany({ where: { name: { endsWith: TAG } }, select: { id: true } });
  const pIds = patients.map((p) => p.id);
  const proIds = pros.map((p) => p.id);
  const apptWhere = { OR: [{ patientId: { in: pIds } }, { professionalId: { in: proIds } }] };
  // Financeiro ligado aos fictícios: lançamentos, fechamentos, horas avulsas e pacotes
  const pkgIds = (await db.sessionPackage.findMany({ where: { patientId: { in: pIds } }, select: { id: true } })).map((p) => p.id);
  const payoutIds = (await db.professionalPayout.findMany({ where: { professionalId: { in: proIds } }, select: { id: true } })).map((p) => p.id);
  await db.cashEntry.deleteMany({ where: { OR: [{ patientId: { in: pIds } }, { professionalId: { in: proIds } }, { packageId: { in: pkgIds } }, { payoutId: { in: payoutIds } }] } });
  // Prontuário dos fictícios: registros assinados são imutáveis no banco; a limpeza da demonstração libera só nesta transação
  await db.$transaction([
    db.$executeRaw`SELECT set_config('minha_clinica.limpeza_demo', 'sim', true)`,
    db.clinicalAddendum.deleteMany({ where: { note: { OR: [{ patientId: { in: pIds } }, { professionalId: { in: proIds } }] } } }),
    db.clinicalNote.deleteMany({ where: { OR: [{ patientId: { in: pIds } }, { professionalId: { in: proIds } }] } }),
    db.exam.deleteMany({ where: { OR: [{ patientId: { in: pIds } }, { professionalId: { in: proIds } }] } }),
  ]);
  const recWhere = { OR: [{ patientId: { in: pIds } }, { professionalId: { in: proIds } }] };
  await db.sessionRecording.deleteMany({ where: recWhere });
  await db.recordingConsent.deleteMany({ where: { patientId: { in: pIds } } });
  // Desfaz as ligações remarcação/compensação/fechamento antes de apagar
  await db.appointment.updateMany({ where: { OR: [apptWhere, { payoutId: { in: payoutIds } }] }, data: { rescheduledFromId: null, compensatesId: null, payoutId: null } });
  await db.workLog.deleteMany({ where: { professionalId: { in: proIds } } });
  await db.professionalPayout.deleteMany({ where: { id: { in: payoutIds } } });
  const appts = await db.appointment.deleteMany({ where: apptWhere });
  await db.careAssignment.deleteMany({ where: { OR: [{ patientId: { in: pIds } }, { professionalId: { in: proIds } }] } });
  await db.appointment.updateMany({ where: { packageId: { in: pkgIds } }, data: { packageId: null } });
  await db.sessionPackage.deleteMany({ where: { id: { in: pkgIds } } });
  await db.waitlistEntry.deleteMany({ where: { OR: [{ patientId: { in: pIds } }, { professionalId: { in: proIds } }] } });
  await db.scheduleBlock.deleteMany({ where: { OR: [{ professionalId: { in: proIds } }, { createdByName: `Demonstração${TAG}` }] } });
  const pats = await db.patient.deleteMany({ where: { id: { in: pIds } } });
  const prs = await db.professional.deleteMany({ where: { id: { in: proIds } } });
  const ins = await db.insuranceProvider.findMany({ where: { name: { endsWith: TAG } }, select: { id: true } });
  let insDeleted = 0;
  for (const i of ins) {
    const used = await db.patientInsurance.count({ where: { providerId: i.id } }) + (await db.appointment.count({ where: { insuranceId: i.id } }));
    if (!used) { await db.insuranceProvider.delete({ where: { id: i.id } }); insDeleted++; }
  }
  console.log(`Removidos: ${pats.count} pacientes, ${appts.count} atendimentos, ${prs.count} profissionais e ${insDeleted} convênios fictícios.`);
}

/**
 * Telefones de mentira: (16) 90000-0NNN. Nenhum celular real começa com 9 0000, então o botão do
 * WhatsApp e a tela Lembretes nunca abrem conversa com um desconhecido. CPF não é preenchido:
 * qualquer CPF válido pode pertencer a alguém.
 */
const fakePhone = (n: number) => `5516900000${String(n).padStart(3, "0")}`;

const ADULTOS = [
  "Mariana Costa Ribeiro", "Carlos Eduardo Nunes", "Fernanda Lopes Martins", "Roberto Almeida Souza", "Juliana Ferraz Pinto",
  "Antônio Carlos Bezerra", "Patrícia Moura Lima", "José Roberto Teixeira", "Luciana Prado Rocha", "Marcelo Tavares Cunha",
  "Cláudia Regina Fontes", "Sérgio Henrique Dias", "Aparecida de Fátima Silva", "Renato Barbosa Gomes", "Vera Lúcia Campos",
  "Paulo César Andrade",
];
const CRIANCAS = [
  ["Lucas Oliveira Santos", "Renata Oliveira", "Mãe"], ["Beatriz Carvalho Mendes", "Thiago Mendes", "Pai"],
  ["Gabriel Rocha Freitas", "Camila Rocha", "Mãe"], ["Isabela Duarte Lima", "Ana Paula Duarte", "Mãe"],
  ["Enzo Martins Araújo", "Rodrigo Araújo", "Pai"], ["Valentina Souza Pires", "Daniela Souza", "Mãe"],
  ["Davi Ferreira Castro", "Priscila Ferreira", "Mãe"], ["Manuela Gonçalves Reis", "Fábio Reis", "Pai"],
  ["Heitor Barros Moreira", "Simone Barros", "Avó"], ["Alice Cardoso Vieira", "Letícia Cardoso", "Mãe"],
  ["Theo Ramos Batista", "Eduardo Batista", "Pai"], ["Laura Nogueira Pacheco", "Carolina Nogueira", "Mãe"],
  ["Miguel Azevedo Correia", "Tatiane Azevedo", "Mãe"], ["Sophia Monteiro Brito", "Gustavo Brito", "Pai"],
] as const;
const ALERTAS = [
  "Prefere horários à tarde", "Usa aparelho auditivo bilateral", "Autorização do convênio vence este mês",
  "Criança com TEA: evitar sala com muito barulho", "Responsável pede contato só por WhatsApp", null, null, null, null,
];

type Slot = { start: Date; end: Date };
const busy = new Map<string, Slot[]>();
const isFree = (key: string, s: Slot) => !(busy.get(key) ?? []).some((b) => b.start < s.end && s.start < b.end);
const take = (key: string, s: Slot) => busy.set(key, [...(busy.get(key) ?? []), s]);

/** Trava: com pacientes reais no banco, só continua com --forcar. */
async function conferirBancoDeTeste() {
  const real = await db.patient.count({ where: { NOT: [{ legacyCode: { startsWith: CODE } }, { name: { contains: "(demo)" } }] } });
  if (real > 0 && !args.has("--forcar")) {
    console.error(`Este banco já tem ${real} paciente(s) que não são fictícios. Por segurança, nada foi feito.`);
    console.error("Se for mesmo uma instalação de teste, rode de novo com --forcar.");
    process.exit(1);
  }
}

async function convenios() {
  const c = await criarConvenios(db);
  console.log(`Convênios fictícios: ${c.batches} lotes e ${c.appts} atendimentos preparados para a conferência.`);
}

async function financeiro() {
  await conferirBancoDeTeste();
  const f = await criarFinanceiro(db);
  console.log(`Financeiro fictício (jan/2026 a mar/2027): ${f.entries} lançamentos e ${f.payouts} fechamentos de profissionais.`);
}

async function criar() {
  const slug = process.env.CLIENTE ?? "_modelo";
  const cfg = ClientConfigSchema.parse(JSON.parse(fs.readFileSync(path.join(process.cwd(), "clientes", slug, "cliente.json"), "utf8")));

  await conferirBancoDeTeste();
  await limpar(); // recriar do zero: as datas acompanham o dia de hoje

  const specialties = await db.specialty.findMany({ where: { active: true }, include: { services: { where: { active: true } } } });
  const rooms = await db.room.findMany({ where: { active: true }, orderBy: { name: "asc" } });
  if (!specialties.length || !rooms.length) throw new Error("Cadastre ao menos uma especialidade com serviço e uma sala antes.");
  const spec = (re: RegExp) => specialties.find((s) => re.test(s.name) && s.services.length) ?? specialties.find((s) => s.services.length)!;

  // Profissionais fictícios
  // Formas de remuneração variadas, para demonstrar o pagamento de profissionais
  type Pay = { payModel: PayModel; payRateCents?: number; payPercent?: number };
  const proDefs: { name: string; council: Council; re: RegExp; color: string; room: RegExp; pay: Pay }[] = [
    { name: "Dra. Camila Fono", council: "CRFA", re: /fono/i, color: "#2EAAF5", room: /01/, pay: { payModel: "POR_HORA", payRateCents: 7000 } },
    { name: "Dr. Rafael Fono", council: "CRFA", re: /fono/i, color: "#17A589", room: /sensorial/i, pay: { payModel: "POR_ATENDIMENTO", payRateCents: 6000 } },
    { name: "Dra. Helena Audio", council: "CRFA", re: /audio/i, color: "#F5A42A", room: /cabine/i, pay: { payModel: "PERCENTUAL", payPercent: 40 } },
    { name: "Dra. Marina Psi", council: "CRP", re: /psic/i, color: "#7C5CD6", room: /02/, pay: { payModel: "POR_HORA", payRateCents: 8000 } },
    { name: "Dr. André Psi", council: "CRP", re: /psic/i, color: "#EE2A5C", room: /02/, pay: { payModel: "NENHUM" } },
  ];
  const pros: (Professional & { services: Service[]; home: Room })[] = [];
  for (const [i, p] of proDefs.entries()) {
    const s = spec(p.re);
    const pro = await db.professional.create({
      data: { name: p.name + TAG, council: p.council, councilNumber: `DEMO-${1000 + i}`, specialtyId: s.id, color: p.color, phone: fakePhone(900 + i), ...p.pay },
    });
    pros.push({ ...pro, services: s.services, home: rooms.find((r) => p.room.test(r.name)) ?? rooms[i % rooms.length] });
  }

  // Convênios: os já cadastrados mais dois fictícios (um fictício usado por paciente real sobrevive à limpeza)
  for (const n of ["Saúde Mais", "Vida Plena"]) await db.insuranceProvider.upsert({ where: { name: n + TAG }, create: { name: n + TAG }, update: { active: true } });
  const insurers = (await db.insuranceProvider.findMany({ where: { active: true } })).filter((i) => !/particular/i.test(i.name));

  // Tabela de preços e regras do contrato dos convênios fictícios (valores inventados)
  for (const [i, conv] of insurers.filter((x) => x.name.endsWith(TAG)).entries()) {
    await db.insuranceContract.upsert({
      where: { insuranceId: conv.id }, update: {},
      create: { insuranceId: conv.id, requiresAuthorization: i === 0, requiresGuide: true, authorizationValidityDays: 30, billingDeadlineDays: 60, paymentTermDays: 30, requiredDocuments: ["Pedido médico"] },
    });
    const sessions = specialties.flatMap((s) => s.services).filter((s) => s.kind === "SESSAO" || s.kind === "EXAME");
    for (const s of sessions) await db.insurancePrice.upsert({ where: { insuranceId_serviceId: { insuranceId: conv.id, serviceId: s.id } }, update: {}, create: { insuranceId: conv.id, serviceId: s.id, priceCents: i === 0 ? 8500 : 7200, maxSessions: 10 } });
  }
  // Almoço de todos os profissionais fictícios, da semana atual em diante
  const blockMonday = weekStart(todaySP());
  await db.scheduleBlock.createMany({
    data: pros.flatMap((p) => Array.from({ length: 28 }, (_, d) => addDays(blockMonday, d)).filter((d) => ![0, 6].includes(new Date(`${d}T12:00:00Z`).getUTCDay())).map((d) => ({
      professionalId: p.id, startsAt: spDateTime(d, "12:00"), endsAt: spDateTime(d, "13:00"), reason: "Almoço", seriesId: `demo-almoco-${p.id}`, createdByName: `Demonstração${TAG}`,
    }))),
  });

  // Pacientes
  const patients: (Patient & { insurances: PatientInsurance[] })[] = [];
  const today = todaySP();
  const DEMO_SOURCES = ["Indicação de paciente", "Indicação médica", "Google", "Instagram", "Convênio", "Escola ou empresa"];
  let n = 0;
  for (const name of ADULTOS) {
    n++;
    const birth = `${1950 + Math.floor(rnd() * 50)}-${String(1 + Math.floor(rnd() * 12)).padStart(2, "0")}-${String(1 + Math.floor(rnd() * 28)).padStart(2, "0")}`;
    const hasWa = n % 6 !== 0;
    patients.push(await db.patient.create({
      data: {
        name, legacyCode: `${CODE}${String(n).padStart(3, "0")}`, birthDate: new Date(birth),
        email: `${name.split(" ")[0].toLowerCase().normalize("NFD").replace(/[^a-z]/g, "")}${n}@exemplo.com`,
        alerts: pick(ALERTAS), consentLgpdAt: new Date(), source: pick(DEMO_SOURCES),
        // Alguns sem WhatsApp, para aparecerem como "sem WhatsApp" nos lembretes
        contacts: hasWa ? { create: [{ kind: "WHATSAPP", value: fakePhone(n) }] } : undefined,
        insurances: insurers.length && rnd() < 0.55
          ? { create: [{ providerId: pick(insurers).id, cardNumber: String(Math.floor(rnd() * 1e12)).padStart(12, "0"), plan: pick(["Enfermaria", "Apartamento", "Básico"]), validUntil: new Date(`${addDays(today, Math.floor(rnd() * 400) - 30)}`) }] }
          : undefined,
      },
      include: { insurances: true },
    }));
  }
  for (const [child, guardian, relation] of CRIANCAS) {
    n++;
    const birth = `${2013 + Math.floor(rnd() * 9)}-${String(1 + Math.floor(rnd() * 12)).padStart(2, "0")}-${String(1 + Math.floor(rnd() * 28)).padStart(2, "0")}`;
    const phone = fakePhone(n);
    patients.push(await db.patient.create({
      data: {
        name: child, legacyCode: `${CODE}${String(n).padStart(3, "0")}`, birthDate: new Date(birth), alerts: pick(ALERTAS), consentLgpdAt: new Date(), source: pick(DEMO_SOURCES),
        guardians: { create: [{ name: guardian, relation, phone: n % 9 === 0 ? null : phone, isLegal: true, isFinancial: true }] },
        insurances: insurers.length && rnd() < 0.6
          ? { create: [{ providerId: pick(insurers).id, cardNumber: String(Math.floor(rnd() * 1e12)).padStart(12, "0"), plan: "Ambulatorial", validUntil: new Date(addDays(today, Math.floor(rnd() * 300) + 10)) }] }
          : undefined,
      },
      include: { insurances: true },
    }));
  }

  // Semanas: 2 passadas, a atual e 2 futuras
  const firstMonday = addDays(weekStart(today), -14);
  const weekdays = [1, 2, 3, 4, 5, ...(cfg.agenda.sabado ? [6] : [])];
  const hours = [8, 9, 10, 11, 13, 14, 15, 16, 17];
  const now = new Date();
  const reminderDay = nextOpenDay(today, cfg.agenda);
  // Horários já ocupados por atendimentos reais (salas são compartilhadas)
  const existing = await db.appointment.findMany({
    where: { startsAt: { gte: spDateTime(addDays(firstMonday, -1), "00:00"), lt: spDateTime(addDays(firstMonday, 36), "00:00") }, status: { notIn: ["CANCELADO", "REAGENDADO"] } },
    select: { roomId: true, startsAt: true, endsAt: true },
  });
  const preload = existing.map((e) => ({ key: `r|${e.roomId}`, slot: { start: e.startsAt, end: e.endsAt } }));

  type Plan = { patient: (typeof patients)[number]; pro: (typeof pros)[number]; serviceId: string; dur: number; price: number; wd: number; hour: number };
  const plans: Plan[] = [];
  const recurring = (pro: (typeof pros)[number]) => pro.services.find((s) => /sess/i.test(s.name)) ?? pro.services[0];
  const fonos = pros.filter((p) => /fono/i.test(p.name));
  const psis = pros.filter((p) => /psi/i.test(p.name));
  for (const [i, patient] of patients.entries()) {
    const isChild = i >= ADULTOS.length;
    // Crianças: fonoterapia (algumas também psicoterapia). Adultos: psicoterapia ou fonoterapia.
    const wanted = isChild ? [fonos[i % fonos.length], ...(i % 3 === 0 ? [psis[i % psis.length]] : [])] : [i % 2 ? psis[i % psis.length] : fonos[i % fonos.length]];
    for (const pro of wanted.filter(Boolean)) {
      const svc = recurring(pro);
      for (let tries = 0; tries < 60; tries++) {
        const wd = pick(weekdays.filter((d) => d !== 6 || isChild));
        const hour = wd === 6 ? pick([8, 9, 10, 11]) : pick(isChild ? hours.filter((h) => h >= 13) : hours);
        const key = `${pro.id}|${wd}|${hour}`;
        if (busy.has(key)) continue;
        busy.set(key, []);
        plans.push({ patient, pro, serviceId: svc.id, dur: svc.durationMin, price: svc.priceCents, wd, hour });
        break;
      }
    }
  }

  const insuranceOf = (p: (typeof patients)[number]) => p.insurances[0]?.providerId ?? null;
  const findSlot = (pro: (typeof pros)[number], fromDate: string, dur: number, maxDays = 6): { date: string; room: string; slot: Slot } | null => {
    for (let d = 0; d <= maxDays; d++) {
      const date = addDays(fromDate, d);
      if (!weekdays.includes(weekday(date))) continue;
      for (const h of [...hours].sort(() => rnd() - 0.5)) {
        const start = spDateTime(date, `${String(h).padStart(2, "0")}:00`);
        const slot = { start, end: new Date(start.getTime() + dur * 60_000) };
        if (!isFree(`p|${pro.id}`, slot)) continue;
        const room = [pro.home, ...rooms].find((r) => isFree(`r|${r.id}`, slot));
        if (room) return { date, room: room.id, slot };
      }
    }
    return null;
  };

  let count = 0;
  const create = async (data: {
    plan: Plan; slot: Slot; roomId: string; status: AppointmentStatus; kind?: "REGULAR" | "ENCAIXE";
    rescheduledFromId?: string; compensatesId?: string; notes?: string; reminder?: boolean;
  }) => {
    take(`p|${data.plan.pro.id}`, data.slot);
    take(`r|${data.roomId}`, data.slot);
    const done = data.status === "REALIZADO";
    const inProgress = data.slot.start < now && now < data.slot.end && data.status === "CONFIRMADO";
    const a = await db.appointment.create({
      data: {
        patientId: data.plan.patient.id, professionalId: data.plan.pro.id, roomId: data.roomId, serviceId: data.plan.serviceId,
        insuranceId: insuranceOf(data.plan.patient), startsAt: data.slot.start, endsAt: data.slot.end,
        status: data.status, kind: data.kind ?? "REGULAR", priceCents: data.plan.price, notes: data.notes,
        rescheduledFromId: data.rescheduledFromId, compensatesId: data.compensatesId,
        arrivedAt: done || inProgress ? new Date(data.slot.start.getTime() - Math.floor(rnd() * 15) * 60_000) : null,
        startedAt: done || inProgress ? data.slot.start : null,
        finishedAt: done ? data.slot.end : null,
        reminderSentAt: data.reminder ? new Date(now.getTime() - Math.floor(rnd() * 120) * 60_000) : null,
        reminderSentBy: data.reminder ? "Recepção" : null,
      },
    });
    count++;
    return a;
  };

  // Primeiro reserva todos os horários fixos, depois cria (remarcações e encaixes usam o que sobrou)
  const occurrences: { plan: Plan; slot: Slot; room: string; date: string }[] = [];
  for (const e of preload) take(e.key, e.slot);
  for (let w = 0; w < 5; w++) {
    for (const plan of plans) {
      const date = addDays(firstMonday, plan.wd - 1 + w * 7);
      const start = spDateTime(date, `${String(plan.hour).padStart(2, "0")}:00`);
      const slot = { start, end: new Date(start.getTime() + plan.dur * 60_000) };
      if (!isFree(`p|${plan.pro.id}`, slot)) continue;
      const room = [plan.pro.home, ...rooms].find((r) => isFree(`r|${r.id}`, slot));
      if (!room) continue;
      take(`p|${plan.pro.id}`, slot);
      take(`r|${room.id}`, slot);
      occurrences.push({ plan, slot, room: room.id, date });
    }
  }
  busy.forEach((v, k) => { if (k.startsWith("p|") || k.startsWith("r|")) busy.set(k, []); });
  for (const e of preload) take(e.key, e.slot);
  for (const o of occurrences) { take(`p|${o.plan.pro.id}`, o.slot); take(`r|${o.room}`, o.slot); }
  const release = (o: (typeof occurrences)[number]) => {
    for (const k of [`p|${o.plan.pro.id}`, `r|${o.room}`]) busy.set(k, (busy.get(k) ?? []).filter((s) => s !== o.slot));
  };

  for (const o of occurrences) {
    release(o);
    const r = rnd();
    const past = o.slot.end < now;
    if (past) {
      if (r < 0.1) {
        const falta = await create({ plan: o.plan, slot: o.slot, roomId: o.room, status: "FALTOU" });
        if (rnd() < 0.6) {
          const s = findSlot(o.plan.pro, addDays(o.date, 1), o.plan.dur);
          if (s) {
            await create({
              plan: o.plan, slot: s.slot, roomId: s.room, kind: "ENCAIXE", compensatesId: falta.id,
              status: s.slot.end < now ? "REALIZADO" : "CONFIRMADO", notes: "Reposição da falta",
            });
          }
        }
      } else if (r < 0.15) {
        await create({ plan: o.plan, slot: o.slot, roomId: o.room, status: "CANCELADO", notes: pick(["Paciente viajou", "Feriado escolar", "Profissional em curso"]) });
      } else if (r < 0.2) {
        const orig = await create({ plan: o.plan, slot: o.slot, roomId: o.room, status: "REAGENDADO" });
        const s = findSlot(o.plan.pro, addDays(o.date, 1), o.plan.dur, 4);
        if (s) await create({ plan: o.plan, slot: s.slot, roomId: s.room, rescheduledFromId: orig.id, status: s.slot.end < now ? "REALIZADO" : "AGENDADO", notes: "Remarcado a pedido do paciente" });
      } else {
        await create({ plan: o.plan, slot: o.slot, roomId: o.room, status: "REALIZADO" });
      }
    } else if (o.date === reminderDay) {
      // Próximo dia de atendimento: alguns já receberam lembrete e confirmaram, a maioria está pendente
      if (r < 0.25) await create({ plan: o.plan, slot: o.slot, roomId: o.room, status: "CONFIRMADO", reminder: true });
      else if (r < 0.4) await create({ plan: o.plan, slot: o.slot, roomId: o.room, status: "AGENDADO", reminder: true });
      else await create({ plan: o.plan, slot: o.slot, roomId: o.room, status: "AGENDADO" });
    } else if (o.date === today) {
      await create({ plan: o.plan, slot: o.slot, roomId: o.room, status: r < 0.8 ? "CONFIRMADO" : "AGENDADO" });
    } else {
      if (r < 0.04) await create({ plan: o.plan, slot: o.slot, roomId: o.room, status: "CANCELADO", notes: "Avisou com antecedência" });
      else await create({ plan: o.plan, slot: o.slot, roomId: o.room, status: r < 0.3 ? "CONFIRMADO" : "AGENDADO" });
    }
  }

  // Avaliações e exames avulsos (audiometria, avaliação), passados e futuros
  for (const pro of pros) {
    const extras = pro.services.filter((s) => !/sess/i.test(s.name));
    for (const svc of extras) {
      for (let k = 0; k < 4; k++) {
        const s = findSlot(pro, addDays(firstMonday, Math.floor(rnd() * 33)), svc.durationMin, 3);
        if (!s) continue;
        const plan: Plan = { patient: pick(patients), pro, serviceId: svc.id, dur: svc.durationMin, price: svc.priceCents, wd: 0, hour: 0 };
        await create({ plan, slot: s.slot, roomId: s.room, status: s.slot.end < now ? (rnd() < 0.85 ? "REALIZADO" : "FALTOU") : rnd() < 0.4 ? "CONFIRMADO" : "AGENDADO" });
      }
    }
  }

  // Vínculo paciente ↔ profissional (o profissional só vê os pacientes dele)
  const pairs = await db.appointment.findMany({ where: { patientId: { in: patients.map((p) => p.id) } }, distinct: ["patientId", "professionalId"], select: { patientId: true, professionalId: true } });
  await db.careAssignment.createMany({ data: pairs, skipDuplicates: true });

  const pront = await prontuarioFicticio(patients.map((p) => p.id), now);

  await convenios();
  const fin = await criarFinanceiro(db);
  console.log(`Criados: ${patients.length} pacientes fictícios, ${pros.length} profissionais fictícios e ${count} atendimentos`);
  console.log(`Prontuário: ${pront.notes} anotações de atendimento e ${pront.exams} exames fictícios.`);
  console.log(`Financeiro: ${fin.entries} lançamentos e ${fin.payouts} fechamentos fictícios (jan/2026 a mar/2027).`);
  console.log(`(de ${addDays(firstMonday, 0)} a ${addDays(firstMonday, 34)}; lembretes para ${reminderDay}).`);
}

// ---------- Prontuário fictício: anotações dos atendimentos, diagnósticos e exames ----------
type Caso = { diag: string; cid: string; evol: string[]; plano: string[] };
const CASOS: Record<"fonoInfantil" | "fonoAdulto" | "audio" | "psiInfantil" | "psiAdulto", Caso[]> = {
  fonoInfantil: [
    { diag: "Transtorno fonológico", cid: "F80.0",
      evol: ["Trabalhado o fonema /r/ em sílabas isoladas com apoio visual. Acertos em cerca de 60% das produções.", "Jogo de pares mínimos (rato/lato). Boa discriminação auditiva; produção ainda instável em palavras.", "Fonema /r/ em palavras: 75% de acerto. Criança participativa, mãe relatou treino em casa.", "Início do /r/ em frases curtas. Ainda substitui /r/ por /l/ na fala espontânea.", "Generalização em conversa dirigida melhorou. Introduzido o arquifonema /S/ em final de sílaba."],
      plano: ["Manter terapia semanal; lição de casa com figuras do /r/.", "Orientada a família a modelar a fala sem corrigir de forma direta.", "Reavaliar em 3 meses."] },
    { diag: "Atraso de linguagem expressiva", cid: "F80.1",
      evol: ["Brincadeira simbólica com cozinha de brinquedo; ampliou enunciados de 2 para 3 palavras com modelo.", "Leitura compartilhada; nomeou 12 figuras novas. Uso espontâneo de verbos de ação.", "Narrativa com sequência de 3 cenas com ajuda. Começou a usar pronomes eu/você.", "Conversa sobre o fim de semana com perguntas abertas; respostas mais longas.", "Boa evolução do vocabulário; ainda omite artigos e preposições."],
      plano: ["Orientar a família a expandir as falas da criança no dia a dia.", "Solicitar avaliação audiológica para descartar perda auditiva.", "Manter 2 sessões semanais."] },
    { diag: "Gagueira do desenvolvimento", cid: "F98.5",
      evol: ["Aplicado protocolo de fluência: 6% de sílabas gaguejadas, com bloqueios em início de frase.", "Técnicas de fala suave e início leve treinadas em leitura. Boa adesão.", "Fala espontânea com menos tensão; bloqueios mais curtos.", "Conversa com estranho (secretária) usando as técnicas com sucesso.", "Redução para 3% de sílabas gaguejadas na amostra de hoje."],
      plano: ["Orientar escola sobre como agir nos momentos de disfluência.", "Manter terapia semanal e registrar diário de fala em casa."] },
  ],
  fonoAdulto: [
    { diag: "Disfonia comportamental", cid: "R49.0",
      evol: ["Avaliação vocal: rouquidão moderada, tempo máximo de fonação reduzido (9 s). Professora, uso vocal intenso.", "Exercícios de trato vocal semiocluído (canudo na água). Melhora imediata da qualidade vocal.", "Higiene vocal revisada; reduziu fala em sala com microfone. Rouquidão leve ao fim do dia.", "Treino de ressonância e coordenação pneumofonoarticulatória.", "Voz adaptada na maior parte do tempo; paciente percebe e corrige o abuso vocal."],
      plano: ["Encaminhada ao otorrinolaringologista para videolaringoscopia.", "Hidratação e pausas vocais; manter exercícios 3x ao dia."] },
    { diag: "Perda auditiva neurossensorial bilateral (adaptação de AASI)", cid: "H90.3",
      evol: ["Anamnese audiológica: dificuldade em ambientes ruidosos e em telefone há 2 anos.", "Teste dos aparelhos auditivos (retroauriculares). Boa percepção de fala em silêncio.", "Ajuste fino: reduzido ganho em agudos por desconforto com sons da cozinha.", "Treino auditivo em ruído; paciente relata uso diário de 10 horas.", "Retorno de 30 dias: satisfeito, sem queixas de microfonia."],
      plano: ["Retorno em 6 meses para revisão dos aparelhos.", "Orientado sobre limpeza e troca de pilhas/carregamento."] },
  ],
  audio: [
    { diag: "Perda auditiva neurossensorial bilateral de grau leve a moderado", cid: "H90.3",
      evol: ["Exames audiológicos realizados conforme solicitação médica. Paciente colaborativo.", "Devolutiva dos resultados ao paciente e familiar; explicadas opções de reabilitação."],
      plano: ["Encaminhado ao otorrinolaringologista com os laudos.", "Indicada avaliação para aparelho auditivo."] },
    { diag: "Perda auditiva condutiva à esquerda", cid: "H90.1",
      evol: ["Audiometria e imitanciometria realizadas. Meatoscopia sem rolha de cera.", "Devolutiva: alteração de orelha média à esquerda."],
      plano: ["Encaminhado ao otorrinolaringologista.", "Repetir audiometria após o tratamento."] },
  ],
  psiInfantil: [
    { diag: "Transtorno de ansiedade de separação", cid: "F93.0",
      evol: ["Sessão lúdica; criança desenhou a família e falou da hora de ir à escola.", "Trabalhada nomeação das emoções com cartões. Relatou medo de a mãe não voltar.", "Orientação aos pais sobre rotina de despedida curta e previsível.", "Criança entrou na sala sem a mãe pela primeira vez.", "Escola relata choro apenas nos primeiros minutos."],
      plano: ["Sessões semanais; devolutiva aos pais a cada 4 sessões.", "Combinar com a escola um objeto de transição."] },
  ],
  psiAdulto: [
    { diag: "Transtorno de ansiedade generalizada", cid: "F41.1",
      evol: ["Paciente relata preocupação constante com trabalho e insônia inicial.", "Psicoeducação sobre ansiedade; registro de pensamentos automáticos como tarefa.", "Revisado o registro: pensamentos catastróficos ligados a cobranças da chefia.", "Treino de respiração diafragmática e reestruturação cognitiva.", "Refere melhora do sono; aplicou técnica em reunião difícil."],
      plano: ["Manter psicoterapia semanal.", "Avaliar encaminhamento ao psiquiatra se a insônia persistir."] },
    { diag: "Episódio depressivo leve", cid: "F32.0",
      evol: ["Humor rebaixado há 3 meses após mudança de cidade; perda de interesse em atividades.", "Planejamento de atividades prazerosas na semana.", "Realizou 3 das 5 atividades combinadas; relata leve melhora do ânimo.", "Trabalhada rede de apoio; retomou contato com amigos antigos.", "Humor mais estável; planeja voltar à academia."],
      plano: ["Manter sessões semanais e monitorar sinais de piora.", "Sem risco identificado no momento."] },
  ],
};

const EXAMES = {
  audiometria: (perda: "neuro" | "condutiva" | "normal") => ({
    type: "Audiometria tonal e vocal",
    result: {
      neuro: "OD: limiares de 25 a 50 dB NA, piores em agudos (4-8 kHz). OE: 30 a 55 dB NA, mesma configuração. IPRF 84% OD e 80% OE.",
      condutiva: "OD: limiares até 20 dB NA. OE: limiares aéreos de 35 a 45 dB NA com via óssea normal (gap aéreo-ósseo de 25 dB). IPRF 100% OD e 92% OE.",
      normal: "Limiares dentro da normalidade bilateralmente (até 20 dB NA). IPRF 100% bilateral.",
    }[perda],
    conclusion: {
      neuro: "Perda auditiva neurossensorial bilateral, de grau leve a moderado, configuração descendente.",
      condutiva: "Perda auditiva condutiva de grau leve à esquerda; audição normal à direita.",
      normal: "Audição dentro dos padrões de normalidade.",
    }[perda],
  }),
  imitancio: (alterada: boolean) => ({
    type: "Imitanciometria",
    result: alterada ? "Curva tipo B à esquerda e tipo A à direita. Reflexos ausentes à esquerda." : "Curva tipo A bilateral. Reflexos acústicos presentes.",
    conclusion: alterada ? "Sugestivo de alteração de orelha média à esquerda." : "Função de orelha média normal bilateral.",
  }),
  bera: { type: "BERA / PEATE", result: "Ondas I, III e V presentes e com latências normais bilateralmente. Limiar eletrofisiológico em 20 dBnNA.", conclusion: "Integridade da via auditiva até o tronco encefálico." },
  pac: { type: "Processamento auditivo central", result: "Alterações em teste dicótico de dígitos (OE 78%) e em padrão de frequência (60%).", conclusion: "Transtorno do processamento auditivo nas habilidades de figura-fundo e ordenação temporal." },
  linguagem: { type: "Avaliação de linguagem", result: "ABFW: vocabulário abaixo do esperado para a idade (68%); fonologia com processos de substituição de líquidas.", conclusion: "Compatível com o diagnóstico em acompanhamento." },
};

/** Anotações assinadas (com diagnóstico na avaliação inicial) para os atendimentos realizados e exames dos fictícios. */
async function prontuarioFicticio(patientIds: string[], now: Date) {
  const owner = await db.user.findFirst({ where: { role: "PROPRIETARIO" }, orderBy: { createdAt: "asc" } });
  if (!owner) return { notes: 0, exams: 0 };
  const appts = await db.appointment.findMany({
    where: { patientId: { in: patientIds }, status: "REALIZADO" },
    include: { professional: true, service: true, patient: { select: { birthDate: true } } },
    orderBy: { startsAt: "asc" },
  });
  const groups = new Map<string, typeof appts>();
  for (const a of appts) groups.set(`${a.patientId}|${a.professionalId}`, [...(groups.get(`${a.patientId}|${a.professionalId}`) ?? []), a]);
  let notes = 0;
  let exams = 0;
  let g = 0;
  for (const list of groups.values()) {
    g++;
    const first = list[0];
    const pro = first.professional;
    const child = !!first.patient.birthDate && first.patient.birthDate.getUTCFullYear() >= 2010;
    const area: keyof typeof CASOS = /audio/i.test(pro.name) ? "audio" : pro.council === "CRP" ? (child ? "psiInfantil" : "psiAdulto") : child ? "fonoInfantil" : "fonoAdulto";
    const caso = CASOS[area][g % CASOS[area].length];
    const confidential = pro.council === "CRP";
    // Em ~1 de cada 4 vínculos o último atendimento fica sem anotação, para mostrar as pendências
    const withNote = g % 4 === 0 && list.length > 1 ? list.slice(0, -1) : list;
    for (const [k, a] of withNote.entries()) {
      const isFirst = k === 0;
      const signedAt = new Date(Math.min((a.finishedAt ?? a.endsAt).getTime() + 20 * 60_000, now.getTime()));
      await db.clinicalNote.create({
        data: {
          patientId: a.patientId, professionalId: a.professionalId, authorId: owner.id, appointmentId: a.id,
          date: new Date(`${new Date(a.startsAt.getTime() - 3 * 3600_000).toISOString().slice(0, 10)}T00:00:00Z`),
          kind: isFirst ? "AVALIACAO" : "EVOLUCAO",
          content: isFirst ? `Avaliação inicial. ${caso.evol[0]}` : caso.evol[k % caso.evol.length],
          diagnosis: isFirst || k % 4 === 0 ? caso.diag : null,
          cid: isFirst || k % 4 === 0 ? caso.cid : null,
          plan: isFirst || k % 2 === 0 ? caso.plano[k % caso.plano.length] : null,
          confidential, signedAt,
        },
      });
      notes++;
      if (area === "audio") {
        const perda = caso.cid === "H90.3" ? "neuro" : caso.cid === "H90.1" ? "condutiva" : "normal";
        for (const ex of [EXAMES.audiometria(perda), EXAMES.imitancio(caso.cid === "H90.1")]) {
          await db.exam.create({ data: { patientId: a.patientId, professionalId: a.professionalId, authorId: owner.id, appointmentId: a.id, date: new Date(`${a.startsAt.toISOString().slice(0, 10)}T00:00:00Z`), ...ex, signedAt } });
          exams++;
        }
      }
    }
    // Exames anteriores trazidos pelo paciente (laudos externos)
    const ext = (area === "fonoInfantil" ? [EXAMES.bera, ...(g % 2 ? [EXAMES.pac] : [EXAMES.linguagem])] : caso.cid === "H90.3" && area !== "audio" ? [EXAMES.audiometria("neuro")] : []);
    for (const [k, ex] of ext.entries()) {
      const d = new Date(first.startsAt.getTime() - (90 + k * 60) * 86400_000);
      await db.exam.create({ data: { patientId: first.patientId, professionalId: null, authorId: owner.id, date: new Date(`${d.toISOString().slice(0, 10)}T00:00:00Z`), ...ex, external: true } });
      exams++;
    }
  }
  return { notes, exams };
}

(args.has("--limpar") ? limpar() : args.has("--convenios") ? convenios() : args.has("--financeiro") ? financeiro() : criar())
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(() => db.$disconnect());
