import QRCode from "qrcode";
import { requireUser } from "@/lib/auth";
import { ROLE_LABEL } from "@/lib/permissions";
import { getClient } from "@/lib/branding";
import { fmtDate } from "@/lib/format";
import { openSecret, otpauthUrl } from "@/lib/totp";
import { cancelTwoFactorSetup, startTwoFactor } from "../actions/account";
import { SoundForm } from "./sound-form";
import { PasswordForm } from "./password-form";
import { ConfirmTwoFactor, ManageTwoFactor } from "./two-factor";

export const metadata = { title: "Minha conta" };

export default async function Conta({ searchParams }: { searchParams: Promise<{ provisoria?: string }> }) {
  const user = await requireUser();
  const { provisoria } = await searchParams;
  const pending = !user.totpEnabledAt && user.totpSecret;
  let qr = "";
  let secret = "";
  if (pending) {
    secret = openSecret(user.totpSecret!);
    qr = await QRCode.toString(otpauthUrl(secret, user.email, getClient().nomeCurto), { type: "svg", margin: 1, width: 200 });
  }
  return (
    <div className="max-w-2xl space-y-4">
      <div>
        <h1 className="h1 mb-1">Minha conta e segurança</h1>
        <p className="text-sm text-gray-500">{user.name} · {user.email} · {ROLE_LABEL[user.role]}</p>
      </div>
      {(provisoria || user.mustChangePassword) && (
        <p className="rounded bg-amber-50 p-3 text-sm text-amber-800">Você entrou com uma senha provisória. Crie a sua senha pessoal para continuar.</p>
      )}
      <section className="card max-w-md">
        <h2 className="h2">Trocar senha</h2>
        <PasswordForm />
      </section>

      {user.professional?.active && (
        <section className="card">
          <h2 className="h2">Aviso de chegada do paciente</h2>
          <p className="mb-2 text-sm text-gray-600">Quando a recepção registra a chegada, um aviso aparece em qualquer tela do sistema e só sai quando você inicia o atendimento.</p>
          <SoundForm initial={user.arrivalSound} />
        </section>
      )}

      <section className="card space-y-3">
        <div className="flex items-center gap-2">
          <h2 className="h2 mb-0">Verificação em duas etapas</h2>
          {user.totpEnabledAt
            ? <span className="rounded bg-lime-50 px-1.5 py-0.5 text-xs text-lime-800">Ativa desde {fmtDate(user.totpEnabledAt)}</span>
            : <span className="rounded bg-gray-100 px-1.5 py-0.5 text-xs text-gray-600">Desativada</span>}
        </div>
        <p className="text-sm text-gray-600">
          Além da senha, o sistema pede um código de 6 dígitos que muda a cada 30 segundos, gerado por um aplicativo no seu celular
          (Google Authenticator, Microsoft Authenticator ou Authy). Mesmo que alguém descubra sua senha, não consegue entrar.
          Recomendado para todos, e essencial para proprietário e administradores.
        </p>
        {user.totpEnabledAt ? (
          <ManageTwoFactor remaining={user.recoveryCodes.length} />
        ) : pending ? (
          <div className="space-y-3">
            <ol className="list-decimal space-y-1 pl-5 text-sm text-gray-700">
              <li>Instale um aplicativo autenticador no celular (Google Authenticator, por exemplo).</li>
              <li>No aplicativo, toque em + e leia o QR code abaixo (ou digite a chave).</li>
              <li>Digite o código de 6 dígitos que aparecer para confirmar.</li>
            </ol>
            <div className="flex flex-wrap items-center gap-4">
              <div className="rounded border border-gray-200 p-2" dangerouslySetInnerHTML={{ __html: qr }} />
              <div className="text-xs text-gray-600">
                <p>Chave para digitar:</p>
                <code className="block break-all rounded bg-gray-50 p-2 text-sm tracking-wider">{secret.match(/.{1,4}/g)?.join(" ")}</code>
              </div>
            </div>
            <ConfirmTwoFactor />
            <form action={cancelTwoFactorSetup}><button className="text-xs text-gray-500 underline">Cancelar</button></form>
          </div>
        ) : (
          <form action={startTwoFactor}><button className="btn">Ativar verificação em duas etapas</button></form>
        )}
      </section>
    </div>
  );
}
