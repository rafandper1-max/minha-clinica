#!/usr/bin/env bash
# Restaura um backup (substitui TODOS os dados atuais do cliente).
#   ./scripts/restaurar.sh <slug> clientes/<slug>/backups/arquivo.dump
set -euo pipefail
cd "$(dirname "$0")/.."
slug="${1:?Uso: $0 <slug> <arquivo.dump>}"; dump="${2:?informe o arquivo .dump}"
envfile="clientes/$slug/.env"
read -r -p "Isto substitui todos os dados de '$slug' pelo backup $dump. Digite o slug para confirmar: " ok
[[ "$ok" == "$slug" ]] || { echo "Cancelado."; exit 1; }
docker compose --env-file "$envfile" stop app
docker compose --env-file "$envfile" exec -T db pg_restore -U clinica -d minha_clinica --clean --if-exists --no-owner < "$dump"
docker compose --env-file "$envfile" start app
echo "Restaurado."
