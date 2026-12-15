import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  // "server-only" só existe para o Next.js; nos testes vira um módulo vazio
  resolve: { alias: { "@": path.resolve(__dirname, "src"), "server-only": path.resolve(__dirname, "tests/stubs/server-only.ts") } },
  test: { environment: "node", fileParallelism: false },
});
