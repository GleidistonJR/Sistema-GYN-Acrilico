import { normalizarTelefone } from './regras';

type ContatoCompartilhado = { nome: string; telefones: string[] };

export function contatosCompartilhados(texto: string): ContatoCompartilhado[] | null {
  const conteudo = texto.replace(/^\*[^*\r\n]{1,40}:\*\s*/, '').trim();
  if (!/^BEGIN:VCARD(?:\r?\n|$)/i.test(conteudo)) return null;
  const limpo = conteudo.replace(/\r\n/g, '\n').replace(/\n[ \t]/g, '');
  const contatos: ContatoCompartilhado[] = [];
  for (const bloco of limpo.matchAll(/^BEGIN:VCARD\n([\s\S]*?)^END:VCARD\s*$/gim)) {
    const campos = bloco[1].split('\n');
    const valor = (chave: string) => campos.find(campo => campo.toUpperCase().startsWith(chave + ':'))?.slice(chave.length + 1);
    const nome = (valor('FN') || valor('X-WA-BIZ-NAME') || valor('N')?.split(';').reverse().filter(Boolean).join(' ') || 'Contato compartilhado')
      .replace(/\\[nN]/g, ' ').replace(/\\([,;\\])/g, '$1').replace(/\s+/g, ' ').trim().slice(0, 120);
    const telefones = new Set<string>();
    for (const campo of campos) {
      const telefone = campo.match(/^(?:[\w-]+\.)?TEL((?:;[^:]*)?):(.+)$/i);
      if (!telefone) continue;
      const waid = telefone[1].match(/(?:^|;)waid="?(\d+)"?(?:;|$)/i)?.[1];
      for (const numero of [waid && '+' + waid, telefone[2].replace(/^tel:/i, '')]) {
        if (!numero) continue;
        try {
          telefones.add(normalizarTelefone(numero));
          break;
        } catch {
          // Outro número do mesmo cartão ainda pode ser utilizável.
        }
      }
    }
    contatos.push({ nome: nome || 'Contato compartilhado', telefones: [...telefones] });
  }
  return contatos;
}
