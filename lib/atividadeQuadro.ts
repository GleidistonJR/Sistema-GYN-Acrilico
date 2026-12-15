import 'server-only';

type Ator = { id: string; email: string; apelido?: string | null; colaborador?: { nome: string } | null };

export function dadosAtividadeQuadro(ator: Ator, texto: string) {
  return {
    autorId: ator.id,
    autor: (ator.colaborador?.nome || ator.apelido || ator.email).slice(0, 160),
    texto,
    atividade: true,
  };
}
