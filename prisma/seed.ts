/**
 * Carga inicial de uma implantação, a partir de clientes/<CLIENTE>/cliente.json.
 * Pode rodar várias vezes: só cria o que ainda não existe.
 *   CLIENTE=inayara-curti npx tsx prisma/seed.ts
 *   DEMO=1 → cria também profissionais e pacientes fictícios para treinamento.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";
import { ClientConfigSchema } from "../src/lib/client-config";
import { DEFAULT_TEMPLATES } from "../src/lib/whatsapp";

const db = new PrismaClient();

async function main() {
  const slug = process.env.CLIENTE ?? "_modelo";
  const file = path.join(process.cwd(), "clientes", slug, "cliente.json");
  const cfg = ClientConfigSchema.parse(JSON.parse(fs.readFileSync(file, "utf8")));
  console.log(`Carga inicial para: ${cfg.nome} (${slug})`);

  // Cores padrão da agenda, usadas quando o cliente.json não define a cor da especialidade
  const PALETA = ["#2EAAF5", "#EE2A5C", "#F5A42A", "#7C5CD6", "#17A589", "#CDA01C", "#E2683C", "#5B6B7F"];
  const COR_INICIAL = "#2EAAF5";
  const specialties = new Map<string, string>();
  for (const [i, name] of cfg.especialidades.entries()) {
    const configured = cfg.coresEspecialidades[name];
    const color = configured ?? PALETA[i % PALETA.length];
    const existing = await db.specialty.findUnique({ where: { name } });
    const s = existing
      ? // Não sobrescreve a cor escolhida nas Configurações, salvo se o cliente.json definir uma
        configured || existing.color === COR_INICIAL
        ? await db.specialty.update({ where: { id: existing.id }, data: { color } })
        : existing
      : await db.specialty.create({ data: { name, color } });
    specialties.set(name, s.id);
  }
  for (const sala of cfg.salas) {
    await db.room.upsert({
      where: { name: sala.nome },
      create: { name: sala.nome, description: sala.descricao },
      update: { description: sala.descricao },
    });
  }
  for (const sv of cfg.servicos) {
    const specialtyId = specialties.get(sv.especialidade);
    if (!specialtyId) throw new Error(`Serviço "${sv.nome}" cita especialidade inexistente: ${sv.especialidade}`);
    const existing = await db.service.findFirst({ where: { name: sv.nome } });
    const data = {
      name: sv.nome, specialtyId, durationMin: sv.duracaoMin,
      priceCents: Math.round(sv.precoReais * 100), tussCode: sv.codigoTuss ?? null,
    };
    if (existing) await db.service.update({ where: { id: existing.id }, data });
    else await db.service.create({ data });
  }
  for (const c of cfg.convenios) {
    await db.insuranceProvider.upsert({
      where: { name: c.nome }, create: { name: c.nome, ansCode: c.registroAns }, update: { ansCode: c.registroAns },
    });
  }

  // Modelos de mensagem de WhatsApp: cria os que faltam, sem mexer nos que a clínica editou
  for (const t of DEFAULT_TEMPLATES) {
    await db.messageTemplate.upsert({ where: { key: t.key }, create: t, update: {} });
  }

  const owner = await db.user.findUnique({ where: { email: cfg.proprietario.email.toLowerCase() } });
  if (!owner) {
    const password = process.env.SENHA_INICIAL_PROPRIETARIO || crypto.randomBytes(9).toString("base64url");
    await db.user.create({
      data: {
        name: cfg.proprietario.nome, email: cfg.proprietario.email.toLowerCase(),
        passwordHash: await bcrypt.hash(password, 12), role: "PROPRIETARIO", mustChangePassword: true,
      },
    });
    console.log("\n================ ACESSO INICIAL ================");
    console.log(`E-mail: ${cfg.proprietario.email}`);
    console.log(`Senha:  ${password}`);
    console.log("Troque a senha no primeiro acesso. Esta senha não será mostrada de novo.");
    console.log("================================================\n");
  } else {
    console.log("Proprietário já existe; senha mantida.");
  }

  if (process.env.DEMO === "1") await demo(specialties);
  console.log("Carga inicial concluída.");
}

async function demo(specialties: Map<string, string>) {
  const all = [...specialties.entries()];
  const fono = all.find(([n]) => /fono/i.test(n)) ?? all[0];
  const psico = all.find(([n]) => /psic/i.test(n));
  const pass = await bcrypt.hash("demo12345", 12);
  const people = [
    { name: "Ana Fono (demo)", email: "fono@demo.local", role: "FONOAUDIOLOGO" as const, council: "CRFA" as const, spec: fono, color: "#2EAAF5" },
    { name: "Bruno Psi (demo)", email: "psi@demo.local", role: "PSICOLOGO" as const, council: "CRP" as const, spec: psico ?? fono, color: "#7C5CD6" },
  ];
  for (const p of people) {
    if (await db.user.findUnique({ where: { email: p.email } })) continue;
    const u = await db.user.create({ data: { name: p.name, email: p.email, passwordHash: pass, role: p.role } });
    await db.professional.create({
      data: { name: p.name, council: p.council, councilNumber: "00000", specialtyId: p.spec[1], userId: u.id, color: p.color },
    });
  }
  if (!(await db.user.findUnique({ where: { email: "recepcao@demo.local" } }))) {
    await db.user.create({ data: { name: "Recepção (demo)", email: "recepcao@demo.local", passwordHash: pass, role: "SECRETARIA" } });
  }
  if ((await db.patient.count()) === 0) {
    await db.patient.create({
      data: {
        name: "João da Silva (demo)", birthDate: new Date("2015-03-10"), alerts: "Prefere horários à tarde",
        contacts: { create: [{ kind: "WHATSAPP", value: "5516999990001" }] },
        guardians: { create: [{ name: "Maria da Silva", relation: "Mãe", phone: "5516999990001", isLegal: true, isFinancial: true }] },
      },
    });
  }
  await demoAgenda();
  console.log("Dados de demonstração criados (senha demo12345).");
}

main().finally(() => db.$disconnect());

/** Alguns atendimentos fictícios nesta semana, para a agenda visual não aparecer vazia no treinamento. */
async function demoAgenda() {
  if ((await db.appointment.count()) > 0) return;
  const pros = await db.professional.findMany({ where: { active: true }, include: { specialty: true }, orderBy: { name: "asc" } });
  const rooms = await db.room.findMany({ where: { active: true }, orderBy: { name: "asc" } });
  if (pros.length === 0 || rooms.length === 0) return;
  const names = ["Laura Mendes (demo)", "Pedro Alves (demo)", "Sofia Ramos (demo)", "Miguel Costa (demo)", "Helena Dias (demo)"];
  const patients = [];
  for (const name of names) patients.push(await db.patient.create({ data: { name } }));
  const today = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
  const monday = new Date(`${today}T12:00:00Z`);
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
  const slots = [8, 9, 10, 14, 15, 16];
  let n = 0;
  for (let day = 0; day < 5; day++) {
    for (const [pi, pro] of pros.entries()) {
      const service = await db.service.findFirst({ where: { specialtyId: pro.specialtyId, active: true } });
      if (!service) continue;
      for (const [si, hour] of slots.entries()) {
        if ((day + si + pi) % 3 === 0) continue; // deixa horários livres
        const d = new Date(monday);
        d.setUTCDate(d.getUTCDate() + day);
        const startsAt = new Date(`${d.toISOString().slice(0, 10)}T${String(hour).padStart(2, "0")}:00:00-03:00`);
        const patient = patients[n++ % patients.length];
        const past = startsAt.getTime() < Date.now() - 3600_000;
        await db.appointment.create({
          data: {
            patientId: patient.id, professionalId: pro.id, roomId: rooms[pi % rooms.length].id, serviceId: service.id,
            startsAt, endsAt: new Date(startsAt.getTime() + service.durationMin * 60_000), priceCents: service.priceCents,
            status: past ? (n % 7 === 0 ? "FALTOU" : "REALIZADO") : n % 2 ? "CONFIRMADO" : "AGENDADO",
          },
        });
        await db.careAssignment.upsert({
          where: { patientId_professionalId: { patientId: patient.id, professionalId: pro.id } },
          create: { patientId: patient.id, professionalId: pro.id },
          update: {},
        });
      }
    }
  }
}
