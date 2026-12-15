/**
 * Carga inicial de uma implantação, a partir de clientes/<CLIENTE>/cliente.json.
 * Roda a cada atualização, mas só cria o que ainda não existe: cadastros entram apenas com a tabela vazia
 * e nada editado em Configurações é sobrescrito.
 *   CLIENTE=inayara-curti npx tsx prisma/seed.ts
 *   DEMO=1 → cria também profissionais e pacientes fictícios para treinamento.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { PrismaClient, type ServiceKind } from "@prisma/client";
import { ClientConfigSchema } from "../src/lib/client-config";
import { DEFAULT_TEMPLATES } from "../src/lib/whatsapp";
import { guessKind } from "../src/lib/catalog";

const db = new PrismaClient();

async function main() {
  const slug = process.env.CLIENTE ?? "_modelo";
  const file = path.join(process.cwd(), "clientes", slug, "cliente.json");
  const cfg = ClientConfigSchema.parse(JSON.parse(fs.readFileSync(file, "utf8")));
  console.log(`Carga inicial para: ${cfg.nome} (${slug})`);

  // Cadastros iniciais (especialidades, salas, serviços, convênios) vêm do cliente.json só na PRIMEIRA
  // carga, com a tabela vazia. Depois disso quem manda é a tela de Configurações: atualizar o sistema
  // nunca sobrescreve preço, duração, cor, ANS ou nome editados lá, nem recria o que foi renomeado.
  const PALETA = ["#2EAAF5", "#EE2A5C", "#F5A42A", "#7C5CD6", "#17A589", "#CDA01C", "#E2683C", "#5B6B7F"];
  if ((await db.specialty.count()) === 0) {
    for (const [i, name] of cfg.especialidades.entries()) {
      await db.specialty.create({ data: { name, color: cfg.coresEspecialidades[name] ?? PALETA[i % PALETA.length] } });
    }
    console.log(`Especialidades criadas: ${cfg.especialidades.length}`);
  }
  const specialties = new Map((await db.specialty.findMany()).map((s) => [s.name, s.id] as const));
  if ((await db.room.count()) === 0) {
    for (const sala of cfg.salas) await db.room.create({ data: { name: sala.nome, description: sala.descricao } });
    console.log(`Salas criadas: ${cfg.salas.length}`);
  }
  if ((await db.service.count()) === 0) {
    for (const sv of cfg.servicos) {
      const specialtyId = specialties.get(sv.especialidade);
      if (!specialtyId) throw new Error(`Serviço "${sv.nome}" cita especialidade inexistente: ${sv.especialidade}`);
      await db.service.create({
        data: {
          name: sv.nome, specialtyId, durationMin: sv.duracaoMin,
          priceCents: Math.round(sv.precoReais * 100), tussCode: sv.codigoTuss ?? null,
          kind: sv.tipo ? (sv.tipo.toUpperCase() as ServiceKind) : guessKind(sv.nome),
        },
      });
    }
    console.log(`Serviços criados: ${cfg.servicos.length}`);
  }
  if ((await db.insuranceProvider.count()) === 0) {
    for (const c of cfg.convenios) await db.insuranceProvider.create({ data: { name: c.nome, ansCode: c.registroAns } });
    console.log(`Convênios criados: ${cfg.convenios.length}`);
  }

  // Modelos de mensagem de WhatsApp: cria os que faltam, sem mexer nos que a clínica editou
  for (const t of DEFAULT_TEMPLATES) {
    await db.messageTemplate.upsert({ where: { key: t.key }, create: t, update: {} });
  }

  // Proprietário: só na primeira carga. Se o e-mail mudar no cliente.json depois, nada é recriado
  // (o e-mail do proprietário se troca em Configurações → Usuários).
  const owner = await db.user.findFirst({ where: { role: "PROPRIETARIO" } });
  if (!owner) {
    // Na nuvem (Vercel), defina SENHA_INICIAL_PROPRIETARIO e PROPRIETARIO_EMAIL nas variáveis do projeto:
    // assim a senha não aparece no log de publicação. Sem elas, vale o cliente.json e uma senha aleatória.
    const definida = Boolean(process.env.SENHA_INICIAL_PROPRIETARIO);
    const password = process.env.SENHA_INICIAL_PROPRIETARIO || crypto.randomBytes(9).toString("base64url");
    const email = (process.env.PROPRIETARIO_EMAIL || cfg.proprietario.email).trim().toLowerCase();
    await db.user.create({
      data: {
        name: cfg.proprietario.nome, email,
        passwordHash: await bcrypt.hash(password, 12), role: "PROPRIETARIO", mustChangePassword: true,
      },
    });
    console.log("\n================ ACESSO INICIAL ================");
    console.log(`E-mail: ${email}`);
    console.log(definida ? "Senha:  a definida em SENHA_INICIAL_PROPRIETARIO" : `Senha:  ${password}`);
    console.log("Troque a senha no primeiro acesso. Esta senha não será mostrada de novo.");
    console.log("================================================\n");
  } else {
    console.log("Proprietário já existe; senha mantida.");
  }

  if (process.env.DEMO === "1" && specialties.size > 0) await demo(specialties);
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
