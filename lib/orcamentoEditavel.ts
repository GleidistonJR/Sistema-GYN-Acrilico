import type { ItemOrcamento } from '@/app/(sistema)/orcamentos/utils/constants';
import type { GrupoOrcamento } from '@/app/(sistema)/orcamentos/utils/gruposOrcamento';
import type { FormularioOrcamento } from './orcamentoFormal';

export const ANEXO_ORCAMENTO = 'gyn-orcamento-editavel-v1.dat';
export const IMAGEM_ORCAMENTO = 'gyn-orcamento-imagem.jpg';
export const LIMITE_ORCAMENTO_EDITAVEL = 650_000;
export const LIMITE_PDF_IMPORTADO = 16 * 1024 * 1024;

export type ItensEditaveis = { itens: ItemOrcamento[]; grupos: GrupoOrcamento[] };
export type OrcamentoEditavel = ItensEditaveis & { formulario: FormularioOrcamento };

const objeto = (valor: unknown): Record<string, unknown> =>
  valor && typeof valor === 'object' && !Array.isArray(valor) ? valor as Record<string, unknown> : {};
const texto = (valor: unknown, maximo: number): valor is string => typeof valor === 'string' && valor.length <= maximo;
const numero = (valor: unknown): valor is number => typeof valor === 'number' && Number.isFinite(valor) && valor >= 0 && valor <= 1e9;
const chave = (valor: unknown): valor is string => typeof valor === 'string' && /^[\w-]{1,100}$/.test(valor);

export function validarItensEditaveis(valor: unknown): ItensEditaveis {
  const { itens, grupos } = objeto(valor);
  const erro = 'Confira os itens editáveis do orçamento.';
  if (!Array.isArray(itens) || !itens.length || itens.length > 500 || !Array.isArray(grupos) || grupos.length > 500) throw new Error(erro);
  const ids = new Set<string>();
  const gruposValidos = grupos.map(valor => {
    const { id, nome } = objeto(valor);
    if (!chave(id) || ids.has(id) || !texto(nome, 1000) || !nome.trim()) throw new Error(erro);
    ids.add(id);
    return { id, nome };
  });
  const idsGrupos = new Set(ids);
  const itensValidos = itens.map(valor => {
    const i = objeto(valor);
    const taxas = objeto(i.taxasAplicadas);
    if (!chave(i.id) || ids.has(i.id)
      || (i.grupoId !== undefined && (!chave(i.grupoId) || !idsGrupos.has(i.grupoId)))
      || !['corte', 'caixa', 'chapa', 'perso', 'custom'].includes(String(i.modoCalculo))
      || ![i.tipoDeChapa, i.corChapa, i.espessuraChapa, i.tipoTampa].every(x => texto(x, 200))
      || (i.materialId !== undefined && !texto(i.materialId, 200))
      || (i.tituloPersonalizado !== undefined && !texto(i.tituloPersonalizado, 1000))
      || (i.descricaoMaterial !== undefined && !texto(i.descricaoMaterial, 1000))
      || !texto(i.descricaoTexto, 4000)
      || ![i.larguraChapa, i.alturaChapa, i.profundidadeCaixa, i.areaChapa, i.valorBaseUnitario,
        i.valorMaterial, i.valorTotalItem, taxas.porcentagemTotal].every(numero)
      || !numero(i.quantidade) || i.quantidade < 1 || i.quantidade > 1_000_000
      || ![taxas.temImposto, taxas.temMaoDeObra, taxas.temProjeto, taxas.temEspecial].every(x => typeof x === 'boolean')) {
      throw new Error(erro);
    }
    ids.add(i.id);
    // A composição comercial é derivada das peças e dos grupos no servidor.
    const item = { ...i };
    delete item.composicao;
    return item as unknown as ItemOrcamento;
  });
  return { itens: itensValidos, grupos: gruposValidos };
}
