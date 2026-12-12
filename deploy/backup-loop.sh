#!/usr/bin/env bash
# Faz um pg_dump por dia na hora BACKUP_HORA e apaga os mais antigos que BACKUP_DIAS.
set -euo pipefail
echo "Backup ativo: todo dia às ${BACKUP_HORA}h, guardando ${BACKUP_DIAS} dias em /backups"
last=""
while true; do
  today=$(date +%F)
  if [[ "$(date +%H)" == "$BACKUP_HORA" && "$last" != "$today" ]]; then
    file="/backups/minha_clinica_$(date +%F_%H%M).dump"
    pg_dump -Fc -f "$file.tmp" && mv "$file.tmp" "$file" && echo "OK $file"
    find /backups -name 'minha_clinica_*.dump' -mtime +"$BACKUP_DIAS" -delete
    last="$today"
  fi
  sleep 300
done
