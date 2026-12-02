import { createDecipheriv, createHash, createHmac, hkdfSync, timingSafeEqual } from 'node:crypto';

const tiposMidia = {
  image: 'Image', sticker: 'Image', video: 'Video', audio: 'Audio', ptt: 'Audio', document: 'Document',
};

function urlAnexo(dados) {
  for (const caminho of [dados.clientUrl, dados.deprecatedMms3Url, dados.directPath]) {
    if (typeof caminho !== 'string' || !caminho) continue;
    const url = URL.parse(caminho, 'https://mmg.whatsapp.net');
    if (url?.protocol === 'https:' && !url.username && !url.password && !url.port &&
      /^mmg(?:-[a-z0-9-]+)?\.whatsapp\.net$/.test(url.hostname)) return url;
  }
}

export async function baixarMidiaDireta(dados, tipo, limite) {
  const categoria = Object.hasOwn(tiposMidia, tipo) ? tiposMidia[tipo] : undefined;
  if (!categoria || !dados || typeof dados.mediaKey !== 'string' || typeof dados.filehash !== 'string') return null;
  const chave = Buffer.from(dados.mediaKey, 'base64');
  const hash = Buffer.from(dados.filehash, 'base64');
  const url = urlAnexo(dados);
  if (!url || chave.length !== 32 || hash.length !== 32) return null;

  const resposta = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(20000) });
  if (!resposta.ok || !resposta.body) {
    await resposta.body?.cancel().catch(() => {});
    return null;
  }
  const maximo = limite + 26; // AES-CBC padding plus the ten-byte authentication tag.
  if (Number(resposta.headers.get('content-length')) > maximo) {
    await resposta.body.cancel();
    throw new Error('Arquivo acima do limite.');
  }
  const material = Buffer.from(hkdfSync('sha256', chave, Buffer.alloc(32), `WhatsApp ${categoria} Keys`, 112));
  const iv = material.subarray(0, 16);
  const mac = createHmac('sha256', material.subarray(48, 80)).update(iv);
  const decipher = createDecipheriv('aes-256-cbc', material.subarray(16, 48), iv);
  const blocos = [];
  let cauda = Buffer.alloc(0);
  let tamanho = 0;
  for await (const bloco of resposta.body) {
    tamanho += bloco.length;
    if (tamanho > maximo) throw new Error('Arquivo acima do limite.');
    const combinado = Buffer.concat([cauda, bloco]);
    if (combinado.length <= 10) { cauda = combinado; continue; }
    const cifrado = combinado.subarray(0, -10);
    cauda = combinado.subarray(-10);
    mac.update(cifrado);
    blocos.push(decipher.update(cifrado));
  }
  if (tamanho < 26 || (tamanho - 10) % 16 !== 0) return null;
  if (!timingSafeEqual(mac.digest().subarray(0, 10), cauda)) return null;
  blocos.push(decipher.final());
  const arquivo = Buffer.concat(blocos);
  return arquivo.length <= limite && timingSafeEqual(createHash('sha256').update(arquivo).digest(), hash) ? arquivo : null;
}
