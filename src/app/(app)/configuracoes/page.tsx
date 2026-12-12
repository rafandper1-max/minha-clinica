import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { ROLE_LABEL } from "@/lib/permissions";
import { brl } from "@/lib/format";
import { addInsurance, addRoom, addService, toggleUser } from "../actions/setup";
import { NewUserForm } from "./new-user-form";

export default async function Configuracoes() {
  await requireUser("setup:write");
  const [users, rooms, services, specialties, providers] = await Promise.all([
    db.user.findMany({ include: { professional: { include: { specialty: true } } }, orderBy: { name: "asc" } }),
    db.room.findMany({ orderBy: { name: "asc" } }),
    db.service.findMany({ include: { specialty: true }, orderBy: { name: "asc" } }),
    db.specialty.findMany({ orderBy: { name: "asc" } }),
    db.insuranceProvider.findMany({ orderBy: { name: "asc" } }),
  ]);
  return (
    <div className="space-y-4">
      <h1 className="h1">Configurações</h1>
      <div className="card">
        <h2 className="h2">Usuários e profissionais</h2>
        <table className="table mb-4">
          <thead><tr><th>Nome</th><th>E-mail</th><th>Perfil</th><th>Profissional</th><th>Situação</th><th></th></tr></thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <td>{u.name}</td><td>{u.email}</td><td>{ROLE_LABEL[u.role]}</td>
                <td>{u.professional ? `${u.professional.council} ${u.professional.councilNumber} · ${u.professional.specialty.name}` : "—"}</td>
                <td>{u.active ? "Ativo" : "Inativo"}</td>
                <td><form action={toggleUser}><input type="hidden" name="id" value={u.id} /><button className="btn-ghost">{u.active ? "Desativar" : "Ativar"}</button></form></td>
              </tr>
            ))}
          </tbody>
        </table>
        <NewUserForm specialties={specialties.map((s) => ({ id: s.id, name: s.name }))} />
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div className="card">
          <h2 className="h2">Salas</h2>
          <ul className="mb-3 text-sm">{rooms.map((r) => <li key={r.id}>{r.name}{r.description && <span className="text-gray-500"> · {r.description}</span>}</li>)}</ul>
          <form action={addRoom} className="flex gap-2"><input className="input" name="name" placeholder="Nova sala" /><button className="btn">Adicionar</button></form>
        </div>
        <div className="card">
          <h2 className="h2">Convênios</h2>
          <ul className="mb-3 text-sm">{providers.map((p) => <li key={p.id}>{p.name}{p.ansCode && <span className="text-gray-500"> · ANS {p.ansCode}</span>}</li>)}</ul>
          <form action={addInsurance} className="flex gap-2"><input className="input" name="name" placeholder="Operadora" /><input className="input w-32" name="ansCode" placeholder="Registro ANS" /><button className="btn">Adicionar</button></form>
        </div>
      </div>

      <div className="card">
        <h2 className="h2">Serviços</h2>
        <table className="table mb-3">
          <thead><tr><th>Serviço</th><th>Especialidade</th><th>Duração</th><th>Preço</th><th>TUSS</th></tr></thead>
          <tbody>{services.map((s) => <tr key={s.id}><td>{s.name}</td><td>{s.specialty.name}</td><td>{s.durationMin} min</td><td>{brl(s.priceCents)}</td><td>{s.tussCode ?? "—"}</td></tr>)}</tbody>
        </table>
        <form action={addService} className="grid gap-2 md:grid-cols-6">
          <input className="input md:col-span-2" name="name" placeholder="Nome do serviço" required />
          <select className="input" name="specialtyId" required>{specialties.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
          <input className="input" name="durationMin" type="number" placeholder="Minutos" required />
          <input className="input" name="price" type="number" step="0.01" placeholder="Preço R$" required />
          <button className="btn justify-center">Adicionar</button>
        </form>
      </div>
    </div>
  );
}
