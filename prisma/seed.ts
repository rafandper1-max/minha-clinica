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

const db = new PrismaClient();

async function main() {
  const slug = process.env.CLIENTE ?? "_modelo";
  const file = path.join(process.cwd(), "clientes", slug, "cliente.json");
  const cfg = ClientConfigSchema.parse(JSON.parse(fs.readFileSync(file, "utf8")));
  console.log(`Carga inicial para: ${cfg.nome} (${slug})`);

  const specialties = new Map<string, string>();
  for (const name of cfg.especialidades) {
    const s = await db.specialty.upsert({ where: { name }, create: { name }, update: {} });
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

  const owner = await db.user.findUnique({ where: { email: cfg.proprietario.email.toLowerCase() } });
  if (!owner) {
    const password = process.env.SENHA_INICIAL_PROPRIETARIO || crypto.randomBytes(9).toString("base64url");
    await db.user.create({
      data: {
        name: cfg.proprietario.nome, email: cfg.proprietario.email.toLowerCase(),
        passwordHash: await bcrypt.hash(password, 12), role: "PROPRIETARIO",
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
  const [fono, psico] = [...specialties.entries()];
  const pass = await bcrypt.hash("demo12345", 12);
  const people = [
    { name: "Ana Fono (demo)", email: "fono@demo.local", role: "FONOAUDIOLOGO" as const, council: "CRFA" as const, spec: fono },
    { name: "Bruno Psi (demo)", email: "psi@demo.local", role: "PSICOLOGO" as const, council: "CRP" as const, spec: psico ?? fono },
  ];
  for (const p of people) {
    if (await db.user.findUnique({ where: { email: p.email } })) continue;
    const u = await db.user.create({ data: { name: p.name, email: p.email, passwordHash: pass, role: p.role } });
    await db.professional.create({
      data: { name: p.name, council: p.council, councilNumber: "00000", specialtyId: p.spec[1], userId: u.id },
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
  console.log("Dados de demonstração criados (senha demo12345).");
}

main().finally(() => db.$disconnect());
