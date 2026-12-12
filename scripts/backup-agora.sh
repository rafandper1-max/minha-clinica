#!/usr/bin/env bash
# Backup imediato do banco de um cliente.
set -euo pipefail
cd "$(dirname "$0")/.."
slug="${1:?Uso: $0 <slug>}"; envfile="clientes/$slug/.env"
file="minha_clinica_$(date +%F_%H%M)_manual.dump"
docker compose --env-file "$envfile" exec -T db pg_dump -U clinica -Fc minha_clinica > "clientes/$slug/backups/$file"
echo "Backup salvo em clientes/$slug/backups/$file"
