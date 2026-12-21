import { redirect } from "next/navigation";

export const metadata = { title: "Trocar senha" };

/** Endereço antigo: a troca de senha agora fica em Minha conta. */
export default function Senha() {
  redirect("/conta");
}
