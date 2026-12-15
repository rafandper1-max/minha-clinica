#!/usr/bin/env bash
# Build na Vercel: aplica migrações e carga inicial (só em produção) e depois compila.
# A Neon entrega DATABASE_URL (com pool, para o app) e DATABASE_URL_UNPOOLED (direta, para migrações).
set -euo pipefail

if [[ "${VERCEL_ENV:-}" == "production" ]]; then
  : "${DATABASE_URL:?Falta DATABASE_URL: conecte o banco Neon ao projeto (Storage).}"
  : "${SESSION_SECRET:?Falta SESSION_SECRET nas variáveis do projeto.}"
  : "${CLIENTE:?Falta CLIENTE (ex.: inayara-curti) nas variáveis do projeto.}"
  if [[ ${#SESSION_SECRET} -lt 32 ]]; then echo "SESSION_SECRET precisa de 32 caracteres ou mais." >&2; exit 1; fi
  DIRETA="${DATABASE_URL_UNPOOLED:-$DATABASE_URL}"
  echo "→ Migrações do banco"
  DATABASE_URL="$DIRETA" npx prisma migrate deploy
  echo "→ Carga inicial ($CLIENTE)"
  DATABASE_URL="$DIRETA" npx tsx prisma/seed.ts
else
  echo "→ Publicação de teste (${VERCEL_ENV:-local}): banco não é alterado."
fi

npx next build
