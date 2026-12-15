#!/usr/bin/env bash
set -euo pipefail

diretorio=/var/lib/gyn-importar-quadro
fase=${1:-detalhes}
[[ "$fase" == detalhes || "$fase" == arquivos ]] || exit 2
exec 9>"$diretorio/$fase.lock"
flock -n 9 || exit 0
servico=sistema-gyn-acrlico-gynweb-o5zq8p
origem=$diretorio/importar-detalhes.mjs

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
    if (( $(awk '/MemAvailable/ {print $2}' /proc/meminfo) < 512000 )); then
      sleep 20
      continue
    fi
    container=$(docker ps -q --filter "label=com.docker.swarm.service.name=$servico" --filter health=healthy | head -n 1)
    if [[ -n "$container" ]] && executarNoContainer "$container" "$@"; then
      return
    fi
    echo 'Migração interrompida neste lote. Retomando em 60 segundos.' >&2
    sleep 60
  done
}

if [[ "$fase" == detalhes ]]; then
  executar
  touch "$diretorio/detalhes-concluidos"
  echo 'Migração de detalhes concluída.'
else
  until [[ -f "$diretorio/detalhes-concluidos" ]]; do
    executar --arquivos
    sleep 15
  done
  executar --arquivos
  echo 'Migração de anexos concluída.'
fi
