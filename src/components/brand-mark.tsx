/** Marca em quatro cores, tirada das cores do cliente (sem usar a logo oficial). */
export function BrandMark({ size = 28 }: { size?: number }) {
  const s = size / 2 - 1;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden>
      <rect x="0" y="0" width={s} height={s} rx={s / 2} fill="var(--cor-secundaria)" />
      <rect x={size - s} y="0" width={s} height={s} rx={s / 2} fill="var(--cor-primaria)" />
      <rect x="0" y={size - s} width={s} height={s} rx={s / 2} fill="var(--cor-destaque1)" />
      <rect x={size - s} y={size - s} width={s} height={s} rx={s / 2} fill="var(--cor-destaque2)" />
    </svg>
  );
}
