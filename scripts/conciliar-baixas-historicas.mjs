import { createDecipheriv, createHash } from 'node:crypto';
import { setTimeout as pausa } from 'node:timers/promises';
import pg from 'pg';

const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
const ignorados = JSON.parse(process.env.GYN_CARTOES_CONFERIDOS || '[]');
const hoje = new Intl.DateTimeFormat('sv-SE', { dateStyle: 'short', timeZone: 'America/Sao_Paulo' }).format(new Date());
const centavos = valor => typeof valor === 'number' && Number.isFinite(valor) ? Math.round(valor * 100) : NaN;
const idValido = id => Number.isSafeInteger(id) && id > 0;
const chaveParcela = (data, valor, forma) => JSON.stringify([data, valor, String(forma)]);
let token;

class Pendencia extends Error {}
const exigir = (condicao, mensagem) => { if (!condicao) throw new Pendencia(mensagem); };

async function consultar(caminho, metodo = 'GET', corpo) {
  await pausa(550);
  const requisitar = () => fetch('https://api.bling.com.br/Api/v3' + caminho, {
    method: metodo, headers: { Authorization: 'Bearer ' + token, 'enable-jwt': '1', 'Content-Type': 'application/json' },
    body: corpo ? JSON.stringify(corpo) : undefined, signal: AbortSignal.timeout(8500),
  });
  let r = await requisitar();
  if (r.status === 429 && metodo === 'GET') {
    await r.body?.cancel();
    await pausa(1500);
    r = await requisitar();
  }
  if (!r.ok) {
    const e = await r.json().catch(() => null);
    const erro = new Error(`Bling HTTP ${r.status}`);
    erro.status = r.status;
    if (r.status === 400 && e?.error?.type === 'VALIDATION_ERROR') throw new Pendencia('Bling recusou a operação por validação.');
    if (r.status === 404) throw new Pendencia('Registro não encontrado no Bling.');
    throw erro;
  }
  return r.status === 204 ? null : (await r.json()).data;
}

async function contasDoPedido(pedido, local) {
  const resultado = new Map();
  const buscar = async (tipo, inicial, final) => {
    for (let pagina = 1; pagina <= 4; pagina++) {
      const filtro = new URLSearchParams({ idContato: String(pedido.contato.id), tipoFiltroData: tipo,
        dataInicial: inicial, dataFinal: final, limite: '100', pagina: String(pagina) });
      const contas = await consultar('/contas/receber?' + filtro);
      exigir(Array.isArray(contas), 'Consulta de contas inválida.');
      for (const conta of contas) {
        const origem = conta.origem;
        if (origem?.tipoOrigem === 'venda' && origem.id === pedido.id
          || origem?.tipoOrigem === 'notafiscal' && idValido(pedido.notaFiscal?.id) && origem.id === pedido.notaFiscal.id) resultado.set(conta.id, conta);
      }
      if (contas.length < 100) return;
    }
    throw new Pendencia('Consulta de contas incompleta.');
  };
  await buscar('V', local[0].vencimento, local.at(-1).vencimento);
  if (resultado.size !== local.length) await buscar('E', pedido.data, pedido.data);
  return [...resultado.values()];
}

async function parear(local, pedido, contas) {
  const grupos = new Map();
  for (const parcela of local) {
    const chave = chaveParcela(parcela.vencimento, parcela.centavos, parcela.formaBling);
    if (!grupos.has(chave)) grupos.set(chave, []);
    grupos.get(chave).push(parcela);
  }
  const pares = [];
  for (const [chave, parcelas] of grupos) {
    const venda = pedido.parcelas.filter(p => chaveParcela(p.dataVencimento, centavos(p.valor), p.formaPagamento?.id) === chave);
    const registros = contas.filter(c => chaveParcela(c.vencimento, centavos(c.valor), c.formaPagamento?.id) === chave);
    exigir(venda.length === parcelas.length && registros.length === parcelas.length, 'Valor, vencimento ou forma de uma parcela diverge do Bling.');
    const pagas = parcelas.filter(p => p.baixa === 'etiqueta' || p.contaReceberBling);
    if (!pagas.length) continue;
    if (pagas.length !== parcelas.length) {
      const posicoes = venda.map(p => pedido.parcelas.indexOf(p) + 1);
      const porPosicao = new Map();
      for (const conta of registros) {
        const dados = await consultar('/contas/receber/' + conta.id);
        const documento = String(dados.numeroDocumento ?? '').match(/^(\d+)\/(\d+)$/);
        const posicao = Number(documento?.[2]);
        exigir(dados.id === conta.id && Number(documento?.[1]) === Number(pedido.numero)
          && posicoes.includes(posicao) && !porPosicao.has(posicao), 'Parcelas iguais sem numeração confirmada no Bling.');
        porPosicao.set(posicao, conta);
      }
      for (const parcela of pagas) {
        const conta = porPosicao.get(posicoes[parcelas.indexOf(parcela)]);
        exigir(conta && (!parcela.contaReceberBling || String(conta.id) === parcela.contaReceberBling),
          'A numeração da conta diverge do vínculo anterior.');
        pares.push({ parcela, conta });
      }
      continue;
    }
    const usadas = new Set(pagas.map(p => p.contaReceberBling).filter(Boolean));
    const livres = registros.filter(c => !usadas.has(String(c.id))).sort((a, b) => a.id - b.id);
    for (const parcela of pagas) {
      const conta = parcela.contaReceberBling ? registros.find(c => String(c.id) === parcela.contaReceberBling) : livres.shift();
      exigir(conta && idValido(conta.id), 'Vínculo anterior da parcela diverge do Bling.');
      pares.push({ parcela, conta });
    }
  }
  return pares;
}

async function conciliar(cartao, idAtendido) {
  const { rows: [confirma] } = await db.query(`SELECT id,titulo,"parcelasEditadas" FROM "QuadroCartao" WHERE id=$1 FOR UPDATE`, [cartao.id]);
  exigir(confirma && confirma.titulo === cartao.titulo && !confirma.parcelasEditadas, 'Cartão ou parcelas foram alterados.');
  const { rows: [tags] } = await db.query(`SELECT bool_or(e.chave='financeiro - pagamento total') AS total,
    bool_or(e.chave='financeiro - entrada') AS entrada FROM "_QuadroCartaoToQuadroEtiqueta" a
    JOIN "QuadroEtiqueta" e ON e.id=a."B" WHERE a."A"=$1`, [cartao.id]);
  exigir(tags?.total || tags?.entrada, 'Etiqueta financeira removida.');
  const { rows: local } = await db.query(`SELECT id,vencimento,ordem,centavos,baixa,"formaBling","contaReceberBling"
    FROM "QuadroParcela" WHERE "cartaoId"=$1 ORDER BY vencimento,ordem`, [cartao.id]);
  exigir(local.length && local.every(p => p.formaBling), 'Parcelas locais incompletas.');
  const indicadas = local.filter(p => p.baixa === 'etiqueta');
  exigir(tags.total ? local.every(p => Boolean(p.baixa)) : indicadas.length === 1 && indicadas[0].id === local[0].id,
    'As baixas locais não correspondem à etiqueta.');
  const busca = await consultar('/pedidos/vendas?' + new URLSearchParams({ numero: cartao.numero, limite: '3' }));
  const exatos = busca.filter(p => String(p.numero) === cartao.numero && idValido(p.id));
  exigir(exatos.length === 1, 'Pedido do Bling sem correspondência única.');
  const pedido = await consultar('/pedidos/vendas/' + exatos[0].id);
  exigir(String(pedido.numero) === cartao.numero && pedido.situacao?.valor !== 2 && idValido(pedido.contato?.id)
    && pedido.parcelas?.length === local.length && centavos(pedido.total) === local.reduce((s, p) => s + p.centavos, 0),
  'Pedido cancelado ou com total/parcelas divergentes.');
  const contas = await contasDoPedido(pedido, local);
  exigir(contas.length === local.length, 'Contas a receber ausentes ou em número diferente das parcelas.');
  const pares = await parear(local, pedido, contas);
  exigir(pares.length && (!tags.total || pares.length === local.length), 'Existem parcelas pagas no cartão sem correspondência confirmada.');

  for (const par of pares.sort((a, b) => a.conta.id - b.conta.id)) {
    await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', ['gyn:bling:receber:' + par.conta.id]);
    const { rows: [jaVinculada] } = await db.query(`SELECT id FROM "QuadroParcela" WHERE "contaReceberBling"=$1 AND id<>$2`,
      [String(par.conta.id), par.parcela.id]);
    exigir(!jaVinculada, 'Conta já vinculada a outra parcela do sistema.');
    const c = await consultar('/contas/receber/' + par.conta.id);
    exigir(c.id === par.conta.id && centavos(c.valor) === par.parcela.centavos, 'Conta divergiu na conferência.');
    const liquidada = c.situacao === 2 && centavos(c.saldo) === 0 && c.borderos?.length;
    exigir(liquidada || (c.situacao === 1 && centavos(c.saldo) === par.parcela.centavos && Array.isArray(c.borderos) && !c.borderos.length
      && idValido(c.portador?.id) && idValido(c.categoria?.id)
      && /^\d{4}-\d{2}-\d{2}$/.test(c.dataEmissao ?? '') && c.dataEmissao <= hoje),
    'Conta parcialmente paga, sem data de lançamento ou com dados financeiros incompletos.');
    par.detalhe = c;
    par.liquidada = liquidada;
  }

  let baixadas = 0;
  for (const { parcela, detalhe, liquidada } of pares) {
    if (!liquidada) {
      await consultar('/contas/receber/' + detalhe.id + '/baixar', 'POST', {
        data: detalhe.dataEmissao, usarDataVencimento: false, portador: { id: detalhe.portador.id },
        categoria: { id: detalhe.categoria.id }, historico: 'Conciliação histórica por etiqueta do Trello · pedido ' + cartao.numero,
        valorRecebido: parcela.centavos / 100,
      });
      const depois = await consultar('/contas/receber/' + detalhe.id);
      if (depois.situacao !== 2 || centavos(depois.saldo) !== 0) throw new Error('Aguardando confirmação da baixa.');
      baixadas++;
    }
    await db.query('UPDATE "QuadroParcela" SET "contaReceberBling"=$1 WHERE id=$2', [String(detalhe.id), parcela.id]);
  }
  let atendido = pedido.situacao?.valor === 1;
  if (tags.total && !atendido) {
    await consultar(`/pedidos/vendas/${pedido.id}/situacoes/${idAtendido}`, 'PATCH');
    atendido = (await consultar('/pedidos/vendas/' + pedido.id)).situacao?.valor === 1;
    if (!atendido) throw new Error('Aguardando confirmação da situação Atendido.');
  }
  return { baixadas, confirmadas: pares.length, atendido };
}

try {
  await db.connect();
  const { rows: [r] } = await db.query('SELECT credenciais FROM "IntegracaoBling" WHERE id=1');
  const dados = Buffer.from(r.credenciais, 'base64');
  const cifra = createDecipheriv('aes-256-gcm', createHash('sha256').update(process.env.BLING_CHAVE_LOCAL).digest(), dados.subarray(0, 12));
  cifra.setAuthTag(dados.subarray(12, 28));
  const cred = JSON.parse(Buffer.concat([cifra.update(dados.subarray(28)), cifra.final()]).toString());
  if (cred.expiraEm < Date.now() + 120_000) throw new Error('Aguardando renovação do token pelo sistema.');
  token = cred.access_token;
  const modelo = (await consultar('/pedidos/vendas?numero=25924&limite=3')).filter(p => String(p.numero) === '25924' && p.situacao?.valor === 1);
  exigir(modelo.length === 1 && idValido(modelo[0].situacao.id), 'Situação Atendido não identificada.');
  const { rows: cartoes } = await db.query(`SELECT q.id,q.titulo,substring(q.titulo from '^([0-9]+)') AS numero
    FROM "QuadroCartao" q WHERE q."origemTrello" IS NOT NULL AND NOT q."parcelasEditadas"
    AND q.titulo ~ '^[1-9][0-9]{0,11}[[:space:]]*[-–—]' AND substring(q.titulo from '^([0-9]+)') <> '25931'
    AND NOT (q.id = ANY($1::uuid[])) AND EXISTS (SELECT 1 FROM "QuadroParcela" p WHERE p."cartaoId"=q.id AND p.baixa='etiqueta' AND p."contaReceberBling" IS NULL)
    ORDER BY (q."arquivadoEm" IS NOT NULL),q."criadoEm" DESC LIMIT 6`, [ignorados]);
  for (const cartao of cartoes) {
    try {
      await db.query('BEGIN');
      await db.query("SET LOCAL lock_timeout='2s'");
      const { rows: [repetido] } = await db.query(`SELECT id FROM "QuadroCartao" WHERE id<>$1 AND substring(titulo from '^([0-9]+)')=$2 LIMIT 1`, [cartao.id, cartao.numero]);
      exigir(!repetido, 'Mais de um cartão com o mesmo número.');
      const resultado = await conciliar(cartao, modelo[0].situacao.id);
      await db.query('COMMIT');
      console.log(JSON.stringify({ id: cartao.id, pedido: cartao.numero, ...resultado }));
    } catch (erro) {
      await db.query('ROLLBACK');
      if (!(erro instanceof Pendencia)) throw erro;
      console.log(JSON.stringify({ id: cartao.id, pedido: cartao.numero, pendencia: erro.message }));
    }
  }
} catch (erro) {
  console.error(erro.message);
  process.exitCode = 1;
} finally {
  await db.end();
}
