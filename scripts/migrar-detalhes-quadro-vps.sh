#!/usr/bin/env bash
set -euo pipefail

exec 9>/var/lib/gyn-importar-quadro/detalhes.lock
flock -n 9 || exit 0
servico=sistema-gyn-acrlico-gynweb-o5zq8p
origem=/var/lib/gyn-importar-quadro/importar-detalhes.mjs

executarNoContainer() {
  local container=$1
  shift
  if [[ -f "$origem" ]]; then
    sed 's|\.\./lib/integracoes/pedidosCliente\.mjs|./lib/integracoes/pedidosCliente.mjs|' "$origem" | docker exec -i "$container" nice -n 10 node --input-type=module - "$@"
  else
    docker exec "$container" nice -n 10 node /app/scripts/importar-detalhes-quadro.mjs "$@"
  fi
}

executar() {
  local container
  while true; do
    container=$(docker ps -q --filter "label=com.docker.swarm.service.name=$servico" --filter health=healthy | head -n 1)
    if [[ -n "$container" ]] && executarNoContainer "$container" "$@"; then
      return
    fi
    echo 'Migração interrompida neste lote. Retomando em 60 segundos.' >&2
    sleep 60
  done
}

executar
executar --arquivos
echo 'Migração de detalhes e anexos concluída.'
