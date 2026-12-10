import { variantesTelefone } from '../whatsapp/conteudo.mjs';

export function numeroPedido(valor) {
  if (typeof valor !== 'string') return null;
  const numero = valor.trim().match(/^(?:pedido\s+)?#?\s*(\d{1,12})$/i)?.[1];
  return numero?.replace(/^0+/, '') || null;
}

export function telefonePedido(valor) {
  if (typeof valor !== 'string' || !/^\+?[\d\s().-]+$/.test(valor.trim())) return null;
  const digitos = valor.replace(/\D/g, '');
  if (valor.trim().startsWith('+') && !(digitos.length > 11 && digitos.startsWith('55'))) return null;
  const numero = digitos.length > 11 && digitos.startsWith('55') ? digitos.slice(2) : digitos;
  if (!/^[1-9]\d\d{8,9}$/.test(numero)) return null;
  return variantesTelefone('+55' + numero).reduce((maior, atual) => atual.length > maior.length ? atual : maior);
}

export function pedidosDoCliente(cliente) {
  const telefone = telefonePedido(cliente.telefone);
  return { OR: [...(telefone ? [{ telefone }] : []), { vinculos: { some: { clienteId: cliente.id } } }] };
}

export function pedidoDoCartao(cartao, telefoneDaVenda) {
  const titulo = typeof cartao.name === 'string' ? cartao.name.trim() : '';
  const atalho = typeof cartao.shortUrl === 'string' && cartao.shortUrl.match(/^https:\/\/trello\.com\/c\/([a-z\d]+)(?:[/?#]|$)/i);
  const id = typeof cartao.id === 'string' && /^[a-f\d]{24}$/i.test(cartao.id) ? cartao.id : null;
  if (!atalho || !titulo || (!telefoneDaVenda && (!id || !/^\s*(?:pedido\s+)?#?\s*\d{3,12}\s*[-–—]/i.test(titulo)))) return null;
  const linhas = (typeof cartao.desc === 'string' ? cartao.desc : '').split(/\r?\n/).map(linha => linha.trim().replaceAll('**', ''));
  const rotuloTelefone = /^(?:[-•]\s*)?(?:n[uú]mero(?:\s+do\s+cliente)?|telefone|tel\.?|celular|whatsapp|contato|fone)\s*[:=-]?\s*([+(\d].*)$/i;
  const encontrados = new Set(linhas.flatMap(linha => {
    const rotulo = linha.match(rotuloTelefone);
    const valor = rotulo?.[1] ?? (linha.match(/^\s*(\(\d{2}\)\s*\d{4,5}-\d{4})\s*$/)?.[1]);
    const telefone = telefonePedido(valor);
    return telefone ? [telefone] : [];
  }));
  const telefone = telefoneDaVenda ? telefonePedido(telefoneDaVenda) : encontrados.size === 1 ? [...encontrados][0] : null;
  if (!telefone) return null;
  const primeiraLinha = telefoneDaVenda || linhas.some(linha => /^Referência GYN /i.test(linha))
    ? linhas.find(linha => linha && !/^(?:Nome:|Referência GYN |https?:\/\/)/i.test(linha) && !rotuloTelefone.test(linha))
    : undefined;
  return { cartao: atalho[1], titulo, telefone, numero: numeroPedido(titulo.split(/[-–—]/, 1)[0]), resumo: primeiraLinha?.slice(0, 240) ?? null,
    criadoEm: id ? new Date(parseInt(id.slice(0, 8), 16) * 1000) : new Date() };
}
