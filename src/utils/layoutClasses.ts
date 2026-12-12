/**
 * Retorna as classes responsivas do container principal de página com
 * espaçamento lateral equilibrado para notebooks, computadores e monitores grandes.
 */
export function obterClasseContainerPagina(extraClasses = ''): string {
  return [
    'mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-12 xl:px-16 2xl:px-20',
    extraClasses,
  ]
    .filter(Boolean)
    .join(' ');
}
