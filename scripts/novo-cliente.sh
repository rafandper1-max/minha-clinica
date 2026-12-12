#!/usr/bin/env bash
# Cria a pasta de configuração de um novo cliente a partir do modelo.
#   ./scripts/novo-cliente.sh clinica-exemplo
set -euo pipefail
cd "$(dirname "$0")/.."
slug="${1:-}"
[[ "$slug" =~ ^[a-z0-9-]+$ ]] || { echo "Uso: $0 <slug-em-minusculas-com-hifens>"; exit 1; }
dir="clientes/$slug"
[[ -e "$dir" ]] && { echo "Já existe: $dir"; exit 1; }
mkdir -p "$dir"
sed "s/\"slug\": \"_modelo\"/\"slug\": \"$slug\"/" clientes/_modelo/cliente.json > "$dir/cliente.json"
echo "Criado $dir/cliente.json"
echo "Próximo passo: edite nome, cores, proprietário, salas, serviços e convênios; depois rode ./scripts/instalar.sh $slug"
