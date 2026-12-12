import { requireUser } from "@/lib/auth";
import { PasswordForm } from "./form";

export default async function Senha() {
  await requireUser();
  return <div className="max-w-sm"><h1 className="h1">Trocar senha</h1><div className="card"><PasswordForm /></div></div>;
}
