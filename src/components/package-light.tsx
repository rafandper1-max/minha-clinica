import { LIGHT_LABEL, type PackageLight } from "@/lib/packages";

const COLOR: Record<PackageLight, string> = { verde: "#65A30D", amarelo: "#EAB308", vermelho: "#DC2626" };

/** Sinal do saldo do pacote. O texto vai junto para quem não distingue as cores ou usa leitor de tela. */
export function LightDot({ light }: { light: PackageLight }) {
  return <span role="img" aria-label={`Pacote: ${LIGHT_LABEL[light]}`} title={`Pacote: ${LIGHT_LABEL[light]}`} className="inline-block h-2.5 w-2.5 shrink-0 rounded-full align-middle" style={{ background: COLOR[light] }} />;
}
