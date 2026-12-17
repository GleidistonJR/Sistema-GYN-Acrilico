export function urlFotoColaborador(id: number, atualizadoEm: Date) {
  return `/api/colaboradores/${id}/foto?v=${atualizadoEm.getTime()}`;
}
