import "server-only";
import fs from "node:fs";
import path from "node:path";
import { ClientConfigSchema, type ClientConfig } from "./client-config";

let cached: ClientConfig | null = null;

export function clientDir(slug = process.env.CLIENTE ?? "_modelo"): string {
  return path.join(process.cwd(), "clientes", slug);
}

/** Lê clientes/<CLIENTE>/cliente.json (padrão: _modelo). */
export function getClient(): ClientConfig {
  if (cached) return cached;
  const file = path.join(clientDir(), "cliente.json");
  cached = ClientConfigSchema.parse(JSON.parse(fs.readFileSync(file, "utf8")));
  return cached;
}
