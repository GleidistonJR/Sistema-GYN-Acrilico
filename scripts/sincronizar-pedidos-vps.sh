#!/usr/bin/env bash
set -euo pipefail

exec 9>/var/lock/gyn-sincronizar-pedidos.lock
flock -n 9 || { echo 'Já existe uma sincronização em andamento.' >&2; exit 1; }

servico=sistema-gyn-acrlico-gynweb-o5zq8p
container=$(docker ps -q --filter "label=com.docker.swarm.service.name=$servico" --filter health=healthy | head -n 1)
[[ -n "$container" ]] || { echo 'Site indisponível para sincronização.' >&2; exit 1; }
docker exec -i "$container" node --input-type=module - "${1:-}" <<'NODE'
import { createHmac } from 'node:crypto';
import { request } from 'node:http';

const chave = process.env.BLING_CHAVE_LOCAL;
if (!chave) throw new Error('Chave da integração indisponível.');
const token = createHmac('sha256', chave).update('gyn:sincronizar-pedidos').digest('hex');
const consulta = process.argv[2] === '--historico' ? '?historico=1'
  : process.argv[2] === '--financeiro' ? '?financeiro=1' : '';
const resposta = await new Promise((resolve, reject) => {
  const chamada = request('http://127.0.0.1:3000/api/integracoes/pedidos/sincronizar' + consulta, {
    method: 'POST', headers: { Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(30 * 60_000),
  }, resolve);
  chamada.on('error', reject);
  chamada.end();
});
resposta.setEncoding('utf8');
for await (const trecho of resposta) process.stdout.write(trecho);
console.log();
if (resposta.statusCode !== 200) process.exitCode = 1;
NODE
