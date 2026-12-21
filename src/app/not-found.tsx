import Link from "next/link";
import { BrandMark } from "@/components/brand-mark";

export const metadata = { title: "Página não encontrada" };

export default function NaoEncontrada() {
  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <div className="card max-w-md text-center">
        <div className="flex justify-center"><BrandMark size={36} /></div>
        <h1 className="h1 mb-1 mt-3">Página não encontrada</h1>
        <p className="text-sm text-gray-600">O endereço pode ter mudado, ou o registro foi removido ou não está liberado para o seu perfil.</p>
        <div className="mt-4 flex justify-center gap-2">
          <Link className="btn" href="/">Ir para Hoje</Link>
          <Link className="btn-ghost px-3 py-1.5 text-sm" href="/pacientes">Pacientes</Link>
        </div>
      </div>
    </div>
  );
}
