import { z } from "zod";

/**
 * Configuração de um cliente (uma clínica). Cada implantação tem o seu arquivo
 * em clientes/<slug>/cliente.json, escolhido pela variável CLIENTE.
 */
export const ClientConfigSchema = z.object({
  slug: z.string().regex(/^[a-z0-9_-]+$/),
  nome: z.string(),
  nomeCurto: z.string(),
  cidade: z.string().optional(),
  site: z.string().optional(),
  fuso: z.string().default("America/Sao_Paulo"),
  cores: z.object({
    primaria: z.string(),
    secundaria: z.string(),
    destaque1: z.string(),
    destaque2: z.string(),
  }),
  logo: z.string().optional(), // caminho relativo a clientes/<slug>/
  proprietario: z.object({ nome: z.string(), email: z.string().email() }),
  especialidades: z.array(z.string()).min(1),
  salas: z.array(z.object({ nome: z.string(), descricao: z.string().optional() })).min(1),
  servicos: z.array(
    z.object({
      nome: z.string(),
      especialidade: z.string(),
      duracaoMin: z.number().int().nonnegative(),
      precoReais: z.number().nonnegative(),
      codigoTuss: z.string().optional(),
      // consulta, avaliacao, sessao, exame, produto ou outro (se faltar, deduz pelo nome)
      tipo: z.enum(["consulta", "avaliacao", "sessao", "exame", "produto", "outro"]).optional(),
    }),
  ),
  convenios: z.array(z.object({ nome: z.string(), registroAns: z.string().optional() })).default([]),
  // Cores da agenda por especialidade (opcional; nome da especialidade → cor #RRGGBB)
  coresEspecialidades: z.record(z.string(), z.string().regex(/^#[0-9a-fA-F]{6}$/)).default({}),
  // Horário de funcionamento exibido na agenda visual
  agenda: z
    .object({
      inicio: z.string().regex(/^\d{2}:\d{2}$/).default("07:00"),
      fim: z.string().regex(/^\d{2}:\d{2}$/).default("20:00"),
      intervaloMin: z.number().int().refine((n) => [5, 10, 15, 20, 30, 60].includes(n)).default(15),
      sabado: z.boolean().default(true),
      domingo: z.boolean().default(false),
    })
    .default({ inicio: "07:00", fim: "20:00", intervaloMin: 15, sabado: true, domingo: false }),
});

export type ClientConfig = z.infer<typeof ClientConfigSchema>;
