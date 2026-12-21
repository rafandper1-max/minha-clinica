import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";

/**
 * O Next 15.5 tem um defeito (vercel/next.js#86055, corrigido na 16.3): com um loading.tsx, a ação é gravada mas a
 * tela pode não atualizar. Aprovar um pagamento deixava "Aguardando aprovação" e o diálogo parava em "Salvando…".
 * Ao atualizar para o Next 16.3 ou mais novo, este teste deixa de valer e o esqueleto pode voltar.
 */
test("sem loading.tsx enquanto o Next for anterior à 16.3", () => {
  const { dependencies } = JSON.parse(readFileSync("package.json", "utf8"));
  const [major, minor] = dependencies.next.replace(/^\D+/, "").split(".").map(Number);
  if (major > 16 || (major === 16 && minor >= 3)) return;
  const app = join("src", "app");
  expect(existsSync(app)).toBe(true);
  expect((readdirSync(app, { recursive: true }) as string[]).filter((f) => /(^|[\\/])loading\.[jt]sx?$/.test(f))).toEqual([]);
});
