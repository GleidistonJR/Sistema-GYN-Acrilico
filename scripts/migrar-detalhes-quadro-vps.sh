#!/usr/bin/env bash
set -euo pipefail

exec 9>/var/lib/gyn-importar-quadro/detalhes.lock
flock -n 9 || exit 0
servico=sistema-gyn-acrlico-gynweb-o5zq8p

executar() {
  local container
  while true; do
    container=$(docker ps -q --filter "label=com.docker.swarm.service.name=$servico" --filter health=healthy | head -n 1)
    if [[ -n "$container" ]] && docker exec "$container" nice -n 10 node /app/scripts/importar-detalhes-quadro.mjs "$@"; then
      return
    fi
    echo 'Migração interrompida neste lote. Retomando em 60 segundos.' >&2
    sleep 60
  done
}

executar
executar --arquivos
echo 'Migração de detalhes e anexos concluída.'
