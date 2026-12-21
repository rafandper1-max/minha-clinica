/** Enquanto a próxima tela carrega: esqueleto leve no lugar do conteúdo, sem tela em branco. */
export default function Carregando() {
  return (
    <div className="animate-pulse space-y-4" aria-busy="true" aria-label="Carregando">
      <div className="h-7 w-48 rounded bg-gray-200" />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[0, 1, 2, 3].map((i) => <div key={i} className="h-20 rounded-lg border border-gray-200 bg-white" />)}
      </div>
      <div className="h-72 rounded-lg border border-gray-200 bg-white" />
    </div>
  );
}
