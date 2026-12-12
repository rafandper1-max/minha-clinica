#!/usr/bin/env bash
# Instala (ou reinstala) o Minha Clínica para um cliente em um servidor Linux com Docker.
#   ./scripts/instalar.sh <slug> [--dominio sistema.clinica.com.br] [--demo]
set -euo pipefail
cd "$(dirname "$0")/.."

slug="${1:-}"; shift || true
dominio=""; demo=0
while [[ $# -gt 0 ]]; do
  case "$1" in
    --dominio) dominio="$2"; shift 2 ;;
    --demo) demo=1; shift ;;
    *) echo "Opção desconhecida: $1"; exit 1 ;;
  esac
done
[[ -n "$slug" ]] || { echo "Uso: $0 <slug> [--dominio meu.dominio] [--demo]"; exit 1; }
cfg="clientes/$slug/cliente.json"
[[ -f "$cfg" ]] || { echo "Não encontrei $cfg. Rode antes: ./scripts/novo-cliente.sh $slug"; exit 1; }

command -v docker >/dev/null || { echo "Docker não instalado. Veja docs/IMPLANTACAO.md, passo 1."; exit 1; }
docker compose version >/dev/null || { echo "Docker Compose v2 não encontrado."; exit 1; }
if grep -q "TROCAR@" "$cfg"; then echo "Edite o e-mail do proprietário em $cfg antes de instalar."; exit 1; fi

envfile="clientes/$slug/.env"
rand() { openssl rand -base64 48 | tr -dc 'A-Za-z0-9' | head -c "$1"; }
if [[ ! -f "$envfile" ]]; then
  senha="$(rand 14)"
  cat > "$envfile" <<ENV
# Gerado por instalar.sh em $(date +%F). NÃO versionar. Guarde uma cópia em local seguro.
CLIENTE=$slug
DB_PASSWORD=$(rand 32)
SESSION_SECRET=$(rand 64)
SENHA_INICIAL_PROPRIETARIO=$senha
DOMINIO=${dominio:-localhost}
COOKIE_SECURE=1
DEMO=$demo
BACKUP_DIAS=30
BACKUP_HORA=02
PORTA_APP=${PORTA_APP:-3000}
PORTA_HTTP=${PORTA_HTTP:-80}
PORTA_HTTPS=${PORTA_HTTPS:-443}
VERSAO=$(git describe --tags --always 2>/dev/null || echo local)
ENV
  chmod 600 "$envfile"
  echo "Gerado $envfile (senhas aleatórias)."
else
  echo "Usando $envfile existente."
  [[ -n "$dominio" ]] && sed -i "s/^DOMINIO=.*/DOMINIO=$dominio/" "$envfile"
fi
mkdir -p "clientes/$slug/backups"

echo "Construindo e subindo os serviços…"
docker compose --env-file "$envfile" up -d --build

echo -n "Aguardando o sistema responder"
for _ in $(seq 1 60); do
  if docker compose --env-file "$envfile" exec -T app curl -fs http://localhost:3000/api/saude >/dev/null 2>&1; then
    echo " ok"; break
  fi
  echo -n "."; sleep 3
done

dom=$(grep '^DOMINIO=' "$envfile" | cut -d= -f2)
email=$(grep -o '"email": *"[^"]*"' "$cfg" | head -1 | sed 's/.*"\([^"]*\)"$/\1/')
echo
echo "=============================================="
echo " Minha Clínica instalado para: $slug"
echo " Endereço: https://$dom"
echo " Proprietário: $email"
echo " Senha inicial: $(grep '^SENHA_INICIAL_PROPRIETARIO=' "$envfile" | cut -d= -f2)"
echo " Troque a senha no primeiro acesso (menu com seu nome)."
echo " Backups diários em clientes/$slug/backups"
echo "=============================================="
