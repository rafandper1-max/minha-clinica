import ExcelJS from "exceljs";
import { APPOINTMENT_COLUMNS, PATIENT_COLUMNS, STATUS_OPTIONS, type ColumnDef } from "./columns";
import { normName, parseCsv } from "./normalize";

export type SheetRow = { row: number; values: Record<string, unknown> };
export type ReadResult = { patients: SheetRow[]; appointments: SheetRow[]; warnings: string[] };

const MAX_ROWS = 20_000;

/* ======================== Modelo para baixar ======================== */

export async function buildTemplate(lists: { professionals: string[]; services: string[]; rooms: string[]; insurances: string[]; clinic: string }) {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Minha Clínica";
  const blue = "FF2EAAF5";

  const info = wb.addWorksheet("Instruções", { properties: { tabColor: { argb: blue } } });
  info.getColumn(1).width = 110;
  const lines: [string, boolean?][] = [
    [`Importação de dados · ${lists.clinic}`, true],
    [""],
    ["Como usar", true],
    ["1. Preencha a aba Pacientes (uma linha por paciente). Só o nome é obrigatório."],
    ["2. Preencha a aba Atendimentos com o histórico (datas passadas) e a agenda futura (datas futuras)."],
    ["3. Não mude os títulos da primeira linha. Pode apagar colunas que não usar."],
    ["4. A linha de EXEMPLO (em cinza) é ignorada; pode apagar ou escrever por cima."],
    ["5. No sistema, vá em Importar dados, envie o arquivo e confira a pré-visualização. Nada é gravado antes de você confirmar."],
    [""],
    ["Regras", true],
    ["• Pacientes com o mesmo CPF (ou mesmo código do sistema anterior) já cadastrados não são duplicados."],
    ["• Profissional, serviço, sala e convênio precisam existir em Configurações. As listas de opções da planilha já trazem os nomes cadastrados."],
    ["• Atendimento repetido (mesmo paciente, profissional, data e hora) não é importado de novo: pode enviar o arquivo mais de uma vez."],
    ["• Linhas com erro não são importadas; o sistema mostra a linha e o motivo para você corrigir e enviar de novo."],
    ["• Também é aceito CSV (separado por ; ou ,) com os mesmos títulos de coluna."],
    [""],
    ["Colunas", true],
  ];
  for (const [t, bold] of lines) info.addRow([t]).font = { bold: !!bold, size: bold ? 12 : 11 };
  for (const [title, cols] of [["Pacientes", PATIENT_COLUMNS], ["Atendimentos", APPOINTMENT_COLUMNS]] as const) {
    info.addRow([`Aba ${title}`]).font = { bold: true };
    for (const c of cols) info.addRow([`   ${c.header}${c.required ? " (obrigatório)" : ""}: ${c.help}`]);
  }

  // Listas para as caixas de seleção
  const listSheet = wb.addWorksheet("Listas", { state: "veryHidden" });
  const listCols = [
    ["Profissionais", lists.professionals],
    ["Serviços", lists.services],
    ["Salas", lists.rooms],
    ["Convênios", lists.insurances],
    ["Situação", STATUS_OPTIONS],
  ] as const;
  const ranges: Record<string, string> = {};
  listCols.forEach(([name, values], i) => {
    const col = String.fromCharCode(65 + i);
    listSheet.getCell(`${col}1`).value = name;
    values.forEach((v, j) => (listSheet.getCell(`${col}${j + 2}`).value = v));
    ranges[name] = `Listas!$${col}$2:$${col}$${Math.max(values.length + 1, 2)}`;
  });

  const addSheet = (title: string, cols: ColumnDef[], example: Record<string, string>, lookups: Record<string, string>) => {
    const ws = wb.addWorksheet(title, { views: [{ state: "frozen", ySplit: 1 }] });
    ws.columns = cols.map((c) => ({ header: c.header, key: c.key, width: c.width ?? 16 }));
    const head = ws.getRow(1);
    head.font = { bold: true, color: { argb: "FFFFFFFF" } };
    head.height = 22;
    cols.forEach((c, i) => {
      const cell = head.getCell(i + 1);
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: c.required ? "FFEE2A5C" : blue } };
      cell.note = c.help || c.header;
    });
    const ex = ws.addRow(cols.map((c) => (c.key === "nome" || c.key === "paciente" ? `EXEMPLO - ${example[c.key] ?? c.example}` : (example[c.key] ?? c.example))));
    ex.font = { italic: true, color: { argb: "FF9CA3AF" } };
    // Caixas de seleção e formato de texto (para não perder zeros à esquerda de CPF/telefone)
    cols.forEach((c, i) => {
      const letter = ws.getColumn(i + 1).letter;
      const list = lookups[c.key];
      for (let r = 2; r <= 2000; r++) {
        const cell = ws.getCell(`${letter}${r}`);
        if (list) cell.dataValidation = { type: "list", allowBlank: true, formulae: [list], showErrorMessage: false };
        if (["cpf", "respCpf", "telefone", "whatsapp", "respTelefone", "codigo", "carteirinha", "rg"].includes(c.key)) cell.numFmt = "@";
      }
    });
    return ws;
  };

  addSheet("Pacientes", PATIENT_COLUMNS, {}, { convenio: ranges["Convênios"] });
  addSheet(
    "Atendimentos",
    APPOINTMENT_COLUMNS,
    { profissional: lists.professionals[0] ?? "", servico: lists.services[0] ?? "", sala: lists.rooms[0] ?? "" },
    { profissional: ranges["Profissionais"], servico: ranges["Serviços"], sala: ranges["Salas"], convenio: ranges["Convênios"], situacao: ranges["Situação"] },
  );
  wb.views = [{ x: 0, y: 0, width: 20000, height: 12000, firstSheet: 0, activeTab: 1, visibility: "visible" }];
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/* ======================== Leitura do arquivo enviado ======================== */

function headerMap(headers: unknown[], cols: ColumnDef[]): Map<number, string> {
  const map = new Map<number, string>();
  headers.forEach((h, i) => {
    const n = normName(String(h ?? ""));
    if (!n) return;
    const col = cols.find((c) => normName(c.header) === n) ?? cols.find((c) => (c.aliases ?? []).some((a) => normName(a) === n));
    if (col && ![...map.values()].includes(col.key)) map.set(i, col.key);
  });
  return map;
}

function rowsFrom(matrix: unknown[][], cols: ColumnDef[], firstRow = 1): { rows: SheetRow[]; missing: string[] } {
  const [headers = [], ...data] = matrix;
  const map = headerMap(headers, cols);
  const found = new Set(map.values());
  const missing = cols.filter((c) => c.required && !found.has(c.key)).map((c) => c.header);
  const rows: SheetRow[] = [];
  data.forEach((cells, i) => {
    const values: Record<string, unknown> = {};
    for (const [idx, key] of map) values[key] = cells[idx];
    const filled = Object.values(values).some((v) => v !== null && v !== undefined && String(v).trim() !== "");
    const first = String(values.nome ?? values.paciente ?? "");
    if (filled && !/^exemplo\b/i.test(first.trim())) rows.push({ row: firstRow + 1 + i, values });
  });
  return { rows, missing };
}

/** Qual das duas planilhas é: pelo nome da aba ou pelas colunas. */
function kindOf(name: string, headers: unknown[]): "patients" | "appointments" | null {
  const n = normName(name);
  if (n.startsWith("paciente")) return "patients";
  if (n.startsWith("atendimento") || n.startsWith("agenda") || n.startsWith("historico") || n.startsWith("consulta")) return "appointments";
  const h = headers.map((x) => normName(String(x ?? "")));
  if (h.includes("data") && (h.includes("hora") || h.includes("horario"))) return "appointments";
  if (h.some((x) => x === "nome" || x === "nome completo")) return "patients";
  return null;
}

export async function readUpload(fileName: string, buf: Buffer): Promise<ReadResult> {
  const out: ReadResult = { patients: [], appointments: [], warnings: [] };
  const add = (kind: "patients" | "appointments", matrix: unknown[][], label: string) => {
    const cols = kind === "patients" ? PATIENT_COLUMNS : APPOINTMENT_COLUMNS;
    const { rows, missing } = rowsFrom(matrix, cols);
    if (missing.length) out.warnings.push(`Aba "${label}": faltam as colunas obrigatórias ${missing.join(", ")}. Ela foi ignorada.`);
    else out[kind].push(...rows);
  };

  if (/\.csv$/i.test(fileName) || /\.txt$/i.test(fileName)) {
    const matrix = parseCsv(decode(buf));
    const kind = kindOf(fileName, matrix[0] ?? []);
    if (!kind) out.warnings.push("Não reconheci se o CSV é de pacientes ou de atendimentos. Use os títulos de coluna do modelo.");
    else add(kind, matrix, fileName);
  } else {
    const wb = new ExcelJS.Workbook();
    try {
      await wb.xlsx.load(buf as unknown as ArrayBuffer);
    } catch {
      throw new Error("Não consegui abrir o arquivo. Envie em formato Excel (.xlsx) ou CSV. Arquivos .xls antigos: abra no Excel e use Salvar como > .xlsx.");
    }
    for (const ws of wb.worksheets) {
      if (ws.state !== "visible") continue;
      const matrix: unknown[][] = [];
      ws.eachRow({ includeEmpty: true }, (row, n) => {
        const vals = (row.values as unknown[]).slice(1);
        matrix[n - 1] = vals.map((v) => (v && typeof v === "object" && "result" in (v as object) ? (v as { result: unknown }).result : v));
      });
      for (let i = 0; i < matrix.length; i++) matrix[i] ??= [];
      if (matrix.length === 0) continue;
      const kind = kindOf(ws.name, matrix[0]);
      if (kind) add(kind, matrix, ws.name);
      else if (normName(ws.name) !== "instrucoes") out.warnings.push(`Aba "${ws.name}" ignorada (não é Pacientes nem Atendimentos).`);
    }
  }
  if (out.patients.length + out.appointments.length > MAX_ROWS) {
    throw new Error(`O arquivo tem mais de ${MAX_ROWS.toLocaleString("pt-BR")} linhas. Divida em arquivos menores.`);
  }
  return out;
}

/** CSV exportado no Brasil costuma vir em Windows-1252 (Latin-1); tenta UTF-8 primeiro. */
function decode(buf: Buffer): string {
  const utf = buf.toString("utf8").replace(/^﻿/, "");
  return utf.includes("�") ? buf.toString("latin1") : utf;
}

