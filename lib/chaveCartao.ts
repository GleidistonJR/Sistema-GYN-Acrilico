export function chaveCartaoLocal(id: string) {
  return 'quadro' + id.replace(/-/g, '');
}

export function idCartaoLocal(chave: string) {
  const partes = chave.match(/^quadro([a-f\d]{8})([a-f\d]{4})([a-f\d]{4})([a-f\d]{4})([a-f\d]{12})$/i);
  return partes ? partes.slice(1).join('-') : null;
}
