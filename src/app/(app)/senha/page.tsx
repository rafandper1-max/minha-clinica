import { redirect } from "next/navigation";

/** Endereço antigo: a troca de senha agora fica em Minha conta. */
export default function Senha() {
  redirect("/conta");
}
