export function arquivosColados(area: DataTransfer | null) {
  if (!area) return [];
  const arquivos = Array.from(area.files);
  if (arquivos.length) return arquivos;
  return Array.from(area.items).flatMap(item => {
    const arquivo = item.kind === 'file' ? item.getAsFile() : null;
    return arquivo ? [arquivo] : [];
  });
}
