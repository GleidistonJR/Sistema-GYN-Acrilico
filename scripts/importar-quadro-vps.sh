#!/usr/bin/env bash
set -euo pipefail

servico=sistema-gyn-acrlico-gynweb-o5zq8p
diretorio=/var/lib/gyn-importar-quadro
mkdir -p "$diretorio"
exec 9>"$diretorio/executando.lock"
flock -n 9 || exit 0

if [[ ! -f "$diretorio/limite" ]]; then
  date -u +%s > "$diretorio/limite"
fi
limite=$(<"$diretorio/limite")
if [[ -f "$diretorio/cursor" ]]; then
  inicio=$(<"$diretorio/cursor")
else
  inicio=$(date -u -d '2010-01-01' +%s)
fi
while (( inicio < limite )); do
  if (( $(awk '/MemAvailable/ {print $2}' /proc/meminfo) < 512000 )); then
    echo 'Pausa para aguardar memória disponível.'
    sleep 20
    continue
  fi
  dia=$(date -u -d "@$inicio" +%F)
  if (( inicio < 1609459200 )); then
    fim=$(date -u -d "$dia +1 year" +%s)
  else
    fim=$(date -u -d "$dia +1 month" +%s)
  fi
  if (( fim > limite )); then fim=$limite; fi

  container=$(docker ps -q --filter "label=com.docker.swarm.service.name=$servico" --filter health=healthy | head -n 1)
  if [[ -n "$container" ]] && retorno=$(docker exec -i "$container" node --input-type=module - "$inicio" "$fim" <<'NODE'
import { createHmac } from 'node:crypto';
const chave = process.env.BLING_CHAVE_LOCAL;
if (!chave) throw new Error('Chave da integração indisponível.');
const token = createHmac('sha256', chave).update('gyn:sincronizar-pedidos').digest('hex');
const [inicio, fim] = process.argv.slice(2).map(segundos => String(Number(segundos) * 1000));
const query = new URLSearchParams({ quadro: '1', inicio, fim });
const resposta = await fetch('http://127.0.0.1:3000/api/integracoes/pedidos/sincronizar?' + query, {
  method: 'POST', headers: { Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(160_000),
});
if (!resposta.ok) throw new Error(`Importação HTTP ${resposta.status}`);
const { cartoes } = await resposta.json();
if (!Number.isSafeInteger(cartoes)) throw new Error('Contagem de cartões inválida.');
console.log(cartoes);
NODE
  ); then
    echo "$dia: $retorno cartões"
    printf '%s\n' "$fim" > "$diretorio/cursor.tmp"
    mv -f "$diretorio/cursor.tmp" "$diretorio/cursor"
    inicio=$fim
    sleep 6
  else
    echo "$dia: tentativa pendente. Nova consulta em 30 segundos." >&2
    sleep 30
  fi
done
echo 'Importação histórica concluída.'
