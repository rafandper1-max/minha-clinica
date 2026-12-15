"use client";
import Link from "next/link";
import { startTransition, useActionState, useState } from "react";
import { importAction, type ImportState } from "../actions/import";
import type { RowIssue } from "@/lib/import/importer";

export function ImportWizard() {
  const [state, action, pending] = useActionState<ImportState, FormData>(importAction, null);
  // O arquivo fica guardado aqui: o mesmo arquivo é enviado para analisar e depois para importar
  const [file, setFile] = useState<File | null>(null);
  const fileName = file?.name ?? "";
  const [lastStep, setLastStep] = useState<"analisar" | "importar">("analisar");

  const submit = (passo: "analisar" | "importar") => {
    if (!file) return;
    const fd = new FormData();
    fd.set("arquivo", file);
    fd.set("passo", passo);
    setLastStep(passo);
    startTransition(() => action(fd));
  };

  const analysis = state?.ok && state.step === "analise" ? state.analysis : null;
  const result = state?.ok && state.step === "concluido" ? state.result : null;
  const toImport = analysis ? analysis.patients.toCreate + analysis.appointments.history + analysis.appointments.future : 0;

  return (
    <div className="space-y-4">
      <ol className="grid gap-3 md:grid-cols-3">
        <Step n={1} title="Baixe o modelo" active={!analysis && !result}>
          <p className="mb-2 text-xs text-gray-600">Planilha Excel com as abas Pacientes e Atendimentos, instruções e listas com os profissionais, serviços e salas já cadastrados.</p>
          <a className="btn" href="/importar/modelo">⬇ Baixar modelo (.xlsx)</a>
        </Step>
        <Step n={2} title="Envie a planilha preenchida" active={!analysis && !result}>
          <div className="space-y-2">
            <input
              className="block w-full text-xs file:mr-2 file:rounded-md file:border-0 file:bg-gray-100 file:px-3 file:py-1.5 file:text-sm"
              type="file"
              name="arquivo"
              accept=".xlsx,.csv,.txt,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
            <button type="button" className="btn" disabled={pending || !fileName} onClick={() => submit("analisar")}>
              {pending && lastStep === "analisar" ? "Analisando…" : "Analisar arquivo"}
            </button>
          </div>
        </Step>
        <Step n={3} title="Confira e importe" active={!!analysis}>
          <p className="text-xs text-gray-600">Veja quantos registros entram, quais linhas têm erro e o motivo. Só as linhas válidas são gravadas; corrija as outras e envie de novo (nada é duplicado).</p>
        </Step>
      </ol>

      {state && !state.ok && <p className="rounded-md bg-red-50 p-3 text-sm text-red-700">{state.message}</p>}

      {analysis && (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Pacientes novos" value={analysis.patients.toCreate} tone="good" />
            <Stat label="Pacientes já cadastrados" value={analysis.patients.existing} hint="não serão duplicados" />
            <Stat label="Atendimentos (histórico + agenda)" value={analysis.appointments.history + analysis.appointments.future} tone="good"
              hint={`${analysis.appointments.history} no histórico · ${analysis.appointments.future} na agenda`} />
            <Stat label="Linhas com erro" value={analysis.patients.invalid + analysis.appointments.invalid} tone={analysis.patients.invalid + analysis.appointments.invalid ? "bad" : undefined} hint="não serão importadas" />
          </div>
          {Object.keys(analysis.appointments.byStatus).length > 0 && (
            <p className="text-xs text-gray-600">Situação dos atendimentos: {Object.entries(analysis.appointments.byStatus).map(([k, v]) => `${k} ${v}`).join(" · ")}</p>
          )}
          {analysis.warnings.map((w) => <p key={w} className="rounded bg-amber-50 p-2 text-sm text-amber-800">{w}</p>)}

          <Issues issues={analysis.issues} fileName={state && state.ok ? state.fileName : ""} />

          {analysis.preview.patients.length > 0 && (
            <Preview title="Prévia · Pacientes" head={["Linha", "Nome", "CPF", "Contato", ""]}
              rows={analysis.preview.patients.map((p) => [p.row, p.name, p.cpf, p.phone, p.action])} />
          )}
          {analysis.preview.appointments.length > 0 && (
            <Preview title="Prévia · Atendimentos" head={["Linha", "Data", "Hora", "Paciente", "Profissional", "Serviço", "Situação"]}
              rows={analysis.preview.appointments.map((a) => [a.row, a.date, a.time, a.patient, a.professional, a.service, a.status])} />
          )}

          <div className="sticky bottom-0 flex flex-wrap items-center gap-3 rounded-lg border border-gray-200 bg-white p-3 shadow-sm">
            <button
              className="btn"
              disabled={pending || toImport === 0}
              onClick={() => {
                if (window.confirm(`Importar ${analysis.patients.toCreate} paciente(s) e ${analysis.appointments.history + analysis.appointments.future} atendimento(s)?`)) submit("importar");
              }}
            >
              {pending && lastStep === "importar" ? "Importando…" : `Importar ${toImport} registro(s) válidos`}
            </button>
            <span className="text-xs text-gray-500">Arquivo: {fileName}. Se mudar a planilha, clique em Analisar de novo.</span>
            <button type="button" className="btn-ghost ml-auto px-3 py-1.5 text-sm" disabled={pending} onClick={() => submit("analisar")}>Analisar de novo</button>
          </div>
        </div>
      )}

      {result && (
        <div className="space-y-4">
          <div className="rounded-lg border border-lime-200 bg-lime-50 p-4 text-sm text-lime-900">
            <p className="text-base font-semibold">Importação concluída</p>
            <p>
              {result.patientsCreated} paciente(s) cadastrado(s) · {result.appointmentsCreated} atendimento(s) gravado(s)
              {result.patientsExisting > 0 && ` · ${result.patientsExisting} paciente(s) já existiam`}
              {result.appointmentsSkipped > 0 && ` · ${result.appointmentsSkipped} atendimento(s) já existiam e foram ignorados`}
            </p>
            <p className="mt-2 flex gap-3">
              <Link className="underline" href="/pacientes">Ver pacientes</Link>
              <Link className="underline" href="/agenda?v=mes">Ver agenda</Link>
            </p>
          </div>
          <Issues issues={result.issues} fileName={state && state.ok ? state.fileName : ""} title="Linhas não importadas" />
        </div>
      )}
    </div>
  );
}

function Step({ n, title, active, children }: { n: number; title: string; active: boolean; children: React.ReactNode }) {
  return (
    <li className={`card ${active ? "" : "opacity-80"}`}>
      <p className="mb-2 flex items-center gap-2 text-sm font-semibold">
        <span className="flex h-6 w-6 items-center justify-center rounded-full text-xs text-white" style={{ background: "var(--cor-primaria)" }}>{n}</span>
        {title}
      </p>
      {children}
    </li>
  );
}

function Stat({ label, value, hint, tone }: { label: string; value: number; hint?: string; tone?: "good" | "bad" }) {
  return (
    <div className="card">
      <p className="text-xs text-gray-500">{label}</p>
      <p className={`text-2xl font-semibold ${tone === "bad" ? "text-red-600" : tone === "good" ? "text-lime-700" : ""}`}>{value.toLocaleString("pt-BR")}</p>
      {hint && <p className="text-[11px] text-gray-500">{hint}</p>}
    </div>
  );
}

function Issues({ issues, fileName, title = "Erros e avisos por linha" }: { issues: RowIssue[]; fileName: string; title?: string }) {
  const [all, setAll] = useState(false);
  if (issues.length === 0) return <p className="rounded bg-lime-50 p-2 text-sm text-lime-800">Nenhum erro encontrado.</p>;
  const shown = all ? issues : issues.slice(0, 50);
  const download = () => {
    const esc = (s: string | number) => `"${String(s).replace(/"/g, '""')}"`;
    const lines = [["Aba", "Linha", "Registro", "Erros", "Avisos"].map(esc).join(";"),
      ...issues.map((i) => [i.sheet, i.row, i.label, i.errors.join(" | "), i.warnings.join(" | ")].map(esc).join(";"))];
    const blob = new Blob(["﻿" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `erros-importacao-${fileName.replace(/\.[^.]+$/, "")}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  return (
    <div className="card">
      <div className="mb-2 flex items-center gap-2">
        <h2 className="h2 mb-0">{title} ({issues.length})</h2>
        <button className="btn-ghost ml-auto" onClick={download}>⬇ Baixar relatório (Excel/CSV)</button>
      </div>
      <div className="overflow-x-auto">
        <table className="table">
          <thead><tr><th>Aba</th><th>Linha</th><th>Registro</th><th>Problema</th></tr></thead>
          <tbody>
            {shown.map((i) => (
              <tr key={`${i.sheet}-${i.row}-${i.errors.join()}`}>
                <td>{i.sheet}</td>
                <td>{i.row}</td>
                <td>{i.label}</td>
                <td>
                  {i.errors.map((e) => <div key={e} className="text-red-700">✖ {e}</div>)}
                  {i.warnings.map((w) => <div key={w} className="text-amber-700">⚠ {w}</div>)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {issues.length > 50 && !all && <button className="mt-2 text-xs underline" onClick={() => setAll(true)}>Mostrar todas as {issues.length} linhas</button>}
    </div>
  );
}

function Preview({ title, head, rows }: { title: string; head: string[]; rows: (string | number)[][] }) {
  return (
    <div className="card overflow-x-auto">
      <h2 className="h2">{title} <span className="text-xs font-normal text-gray-500">(primeiras linhas)</span></h2>
      <table className="table">
        <thead><tr>{head.map((h) => <th key={h}>{h}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}
