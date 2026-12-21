import { headers } from "next/headers";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { ConfirmButton } from "@/components/confirm-button";
import { renewCalendarLink, revokeCalendarLink } from "../actions/account";
import { CalendarLinks, InstallButton } from "./client";

export const metadata = { title: "Agenda no celular" };

export default async function Celular() {
  const user = await requireUser("schedule:read");
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  const base = `${proto}://${host}`;
  const isLocal = /^(localhost|127\.|192\.168\.|10\.)/.test(host);
  const seeAll = can(user.role, "patients:read-all");
  const professionals = seeAll ? await db.professional.findMany({ where: { active: true }, orderBy: { name: "asc" } }) : [];
  const options = [
    ...(user.professional ? [{ value: user.professional.id, label: `Minha agenda (${user.professional.name})` }] : []),
    ...(seeAll ? [{ value: "todos", label: "Todos os atendimentos da clínica" }] : []),
    ...professionals.filter((p) => p.id !== user.professional?.id).map((p) => ({ value: p.id, label: p.name })),
  ];

  return (
    <div className="max-w-3xl space-y-4">
      <div>
        <h1 className="h1 mb-1">Agenda no celular</h1>
        <p className="text-sm text-gray-600">Duas formas de levar a agenda no bolso. Elas podem ser usadas juntas.</p>
      </div>

      <section className="card space-y-3">
        <h2 className="h2">1. Instalar o sistema como aplicativo</h2>
        <p className="text-sm text-gray-600">
          O sistema abre como um app, com ícone na tela inicial, em tela cheia e com o menu adaptado ao celular.
          Tudo o que você faz nele vale na hora para toda a equipe (é o mesmo sistema).
        </p>
        <InstallButton />
        <div className="grid gap-3 text-sm sm:grid-cols-2">
          <div className="rounded-md bg-gray-50 p-3">
            <p className="mb-1 font-medium">Android (Chrome)</p>
            <ol className="list-decimal space-y-0.5 pl-5 text-gray-700">
              <li>Abra o endereço do sistema no Chrome e entre com seu login.</li>
              <li>Toque no menu ⋮ no canto superior.</li>
              <li>Toque em <strong>Instalar app</strong> (ou Adicionar à tela inicial).</li>
            </ol>
          </div>
          <div className="rounded-md bg-gray-50 p-3">
            <p className="mb-1 font-medium">iPhone (Safari)</p>
            <ol className="list-decimal space-y-0.5 pl-5 text-gray-700">
              <li>Abra o endereço do sistema no Safari e entre com seu login.</li>
              <li>Toque em Compartilhar (quadrado com seta para cima).</li>
              <li>Toque em <strong>Adicionar à Tela de Início</strong>.</li>
            </ol>
          </div>
        </div>
      </section>

      <section className="card space-y-3">
        <h2 className="h2">2. Ver os atendimentos no Google Agenda ou no calendário do iPhone</h2>
        <p className="text-sm text-gray-600">
          Assine a agenda pelo link abaixo e os atendimentos aparecem no calendário do celular, junto com seus compromissos,
          e se atualizam sozinhos (o Google Agenda atualiza a cada poucas horas; o iPhone conforme a configuração dele).
          É só leitura: para marcar, remarcar ou cancelar, use o sistema.
        </p>
        {isLocal && (
          <p className="rounded bg-amber-50 p-2 text-xs text-amber-800">
            Você está acessando por um endereço local ({host}). O Google Agenda só consegue ler o link quando o sistema estiver publicado
            na internet com o domínio da clínica. Num endereço local, o link funciona apenas em aparelhos na mesma rede.
          </p>
        )}
        {options.length === 0 ? (
          <p className="text-sm text-gray-500">Seu perfil não tem agenda própria para assinar.</p>
        ) : user.calendarToken ? (
          <>
            <CalendarLinks base={`${base}/calendario/${user.calendarToken}`} options={options} />
            <div className="flex flex-wrap gap-2 border-t border-gray-100 pt-3">
              <form action={renewCalendarLink}>
                <ConfirmButton className="btn-ghost px-3 py-1.5 text-sm" message="Gerar um link novo? O link atual para de funcionar e você precisará assinar de novo nos aparelhos.">
                  Gerar link novo
                </ConfirmButton>
              </form>
              <form action={revokeCalendarLink}>
                <ConfirmButton className="btn-ghost px-3 py-1.5 text-sm" message="Desativar o link? A agenda deixa de atualizar nos aparelhos onde foi assinada.">
                  Desativar link
                </ConfirmButton>
              </form>
              <p className="w-full text-[11px] text-gray-500">O link é pessoal e secreto: não compartilhe. Se perder o celular ou alguém sair da equipe, gere um link novo.</p>
            </div>
          </>
        ) : (
          <form action={renewCalendarLink}>
            <button className="btn">Criar meu link de agenda</button>
          </form>
        )}
      </section>
    </div>
  );
}
