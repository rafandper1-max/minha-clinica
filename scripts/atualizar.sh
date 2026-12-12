#!/usr/bin/env bash
# Atualiza um cliente para a versão atual do código (faz backup antes).
#   ./scripts/atualizar.sh <slug> [tag-ou-branch]
set -euo pipefail
cd "$(dirname "$0")/.."
slug="${1:?Uso: $0 <slug> [versão]}"; versao="${2:-}"
envfile="clientes/$slug/.env"
[[ -f "$envfile" ]] || { echo "Cliente não instalado: $envfile"; exit 1; }
./scripts/backup-agora.sh "$slug"
if [[ -n "$versao" ]]; then git fetch --tags && git checkout "$versao"; else git pull --ff-only; fi
sed -i "s/^VERSAO=.*/VERSAO=$(git describe --tags --always)/" "$envfile"
docker compose --env-file "$envfile" up -d --build
echo "Atualizado para $(git describe --tags --always)."
