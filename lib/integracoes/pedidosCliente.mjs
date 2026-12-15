const ddds = new Set('11 12 13 14 15 16 17 18 19 21 22 24 27 28 31 32 33 34 35 37 38 41 42 43 44 45 46 47 48 49 51 53 54 55 61 62 63 64 65 66 67 68 69 71 73 74 75 77 79 81 82 83 84 85 86 87 88 89 91 92 93 94 95 96 97 98 99'.split(' '));

function lerTelefone(valor) {
  if (typeof valor !== 'string') return null;
  const texto = valor.trim();
  if (!/^\+?[\d\s()./\-–—]+$/.test(texto)) return null;
  let digitos = texto.replace(/\D/g, '');
  if (digitos.startsWith('0055') && digitos.length >= 14) digitos = digitos.slice(4);
  else if (digitos.startsWith('55') && digitos.length >= 12) digitos = digitos.slice(2);
  else if (digitos.startsWith('0') && [13, 14].includes(digitos.length)) digitos = digitos.slice(3);
  else if (digitos.startsWith('0') && [11, 12].includes(digitos.length)) digitos = digitos.slice(1);
  const ddd = digitos.length >= 10 ? digitos.slice(0, 2) : null;
  const local = ddd ? digitos.slice(2) : digitos;
  if ((ddd && !ddds.has(ddd)) || (!ddd && texto.startsWith('+'))) return null;
  if (!/^(?:[2-9]\d{7}|9\d{8})$/.test(local)) return null;
  return { ddd, local: /^[6-9]\d{7}$/.test(local) ? '9' + local : local };
}

export function numeroPedido(valor) {
  if (typeof valor !== 'string') return null;
  const numero = valor.trim().match(/^(?:pedido\s+)?#?\s*(\d{1,12})$/i)?.[1];
  return numero?.replace(/^0+/, '') || null;
}

export function telefonePedido(valor) {
  const telefone = lerTelefone(valor);
  return telefone?.ddd ? '+55' + telefone.ddd + telefone.local : null;
}

export function indexarTelefonesLocais(contatos) {
  const porNumero = new Map();
  for (const { id, telefone } of contatos) {
    const dados = lerTelefone(telefone);
    if (!dados?.ddd) continue;
    const registros = porNumero.get(dados.local) ?? new Map();
    registros.set(id, '+55' + dados.ddd + dados.local);
    porNumero.set(dados.local, registros);
  }
  return porNumero;
}

export function pedidosDoCliente(cliente) {
  const telefone = telefonePedido(cliente.telefone);
  return { OR: [...(telefone ? [{ telefone, contatosGerenciados: false }] : []), { vinculos: { some: { clienteId: cliente.id } } }] };
}

const rotuloTelefone = /^(?:[-•]\s*)?(?:(?:n[uú]mero(?:\s+do\s+cliente)?|telefone(?:\s+do\s+cliente)?|tel|celular|whats\s*app|wpp|contato|fone)\b|n[º°])\.?\s*[:=–—-]?\s*(.*)$/i;
const numeroEmTexto = /(?<!\d)(?:(?:\+?55|0055)[ .-]*)?(?:(?:\(\d{2}\)|\d{2})[ .-]*)?(?:9\d{4}|[2-9]\d{3})[ .\-–—]*\d{4}(?!\d)/g;

function telefonesNoCartao(linhas) {
  let contexto = false;
  return linhas.flatMap(linha => {
    const rotulo = linha.match(rotuloTelefone);
    if (rotulo) contexto = true;
    const url = linha.match(/(?:wa\.me\/|[?&]phone=)(\d{10,13})(?!\d)/i);
    if (url) return [url[1]];
    const valor = rotulo ? rotulo[1] : linha.replace(/^[-•]\s*/, '');
    if (lerTelefone(valor) && (rotulo || contexto || /[()\-–—]/.test(valor))) return [valor];
    if (rotulo && valor) return Array.from(valor.matchAll(numeroEmTexto), resultado => resultado[0]);
    if (!rotulo && linha && !/^\s*(?:nome|cliente|empresa)\b/i.test(linha)) contexto = false;
    return [];
  });
}

export function telefonesDoCartao(descricao) {
  const linhas = descricao.split(/\r?\n/).map(linha => linha.trim().replace(/[*_`]/g, ''));
  return [...new Set(telefonesNoCartao(linhas).map(telefonePedido).filter(Boolean))];
}

export function dadosPedidoDoCartao(cartao) {
  const titulo = typeof cartao.name === 'string' ? cartao.name.trim() : '';
  const atalho = typeof cartao.shortUrl === 'string' && cartao.shortUrl.match(/^https:\/\/trello\.com\/c\/([a-z\d]+)(?:[/?#]|$)/i);
  const id = typeof cartao.id === 'string' && /^[a-f\d]{24}$/i.test(cartao.id) ? cartao.id : null;
  if (!atalho || !titulo) return null;
  return { cartao: atalho[1], titulo, numero: numeroPedido(titulo.split(/[-–—]/, 1)[0]),
    criadoEm: id ? new Date(parseInt(id.slice(0, 8), 16) * 1000) : new Date() };
}

export function pedidoDoCartao(cartao, telefoneDaVenda, contatosLocais) {
  const dados = dadosPedidoDoCartao(cartao);
  if (!dados || (!telefoneDaVenda && (!/^[a-f\d]{24}$/i.test(cartao.id ?? '') || !/^\s*(?:pedido\s+)?#?\s*\d{3,12}\s*[-–—]/i.test(dados.titulo)))) return null;
  const linhas = (typeof cartao.desc === 'string' ? cartao.desc : '').split(/\r?\n/).map(linha => linha.trim().replace(/[*_`]/g, ''));
  const candidatos = telefoneDaVenda ? [] : telefonesNoCartao(linhas).map(lerTelefone).filter(Boolean);
  const completos = new Set(candidatos.filter(c => c.ddd).map(c => '+55' + c.ddd + c.local));
  const encontrados = new Set(candidatos.flatMap(c => {
    if (c.ddd) return ['+55' + c.ddd + c.local];
    const explicitos = [...completos].filter(n => n.slice(5) === c.local);
    if (explicitos.length) return explicitos;
    const registros = contatosLocais?.get(c.local);
    return registros?.size === 1 ? [...registros.values()] : [];
  }));
  const telefone = telefoneDaVenda ? telefonePedido(telefoneDaVenda) : encontrados.size === 1 ? [...encontrados][0] : null;
  if (!telefone) return null;
  const primeiraLinha = telefoneDaVenda || linhas.some(linha => /^Referência GYN /i.test(linha))
    ? linhas.find(linha => linha && !/^(?:Nome:|Referência GYN |https?:\/\/)/i.test(linha) && !rotuloTelefone.test(linha))
    : undefined;
  return { ...dados, telefone, resumo: primeiraLinha?.slice(0, 240) ?? null };
}
