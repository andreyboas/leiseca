const ENTIDADES_NOMEADAS: Record<string, string> = {
  nbsp: ' ',
  xa0: ' ',
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  ndash: '–',
  mdash: '—',
  laquo: '«',
  raquo: '»',
  sect: '§',
  ordm: 'º',
  ordf: 'ª',
  deg: '°',
  copy: '©',
  reg: '®',
  aacute: 'á',
  Aacute: 'Á',
  agrave: 'à',
  Agrave: 'À',
  acirc: 'â',
  Acirc: 'Â',
  atilde: 'ã',
  Atilde: 'Ã',
  eacute: 'é',
  Eacute: 'É',
  ecirc: 'ê',
  Ecirc: 'Ê',
  iacute: 'í',
  Iacute: 'Í',
  oacute: 'ó',
  Oacute: 'Ó',
  ocirc: 'ô',
  Ocirc: 'Ô',
  otilde: 'õ',
  Otilde: 'Õ',
  uacute: 'ú',
  Uacute: 'Ú',
  uuml: 'ü',
  Uuml: 'Ü',
  ccedil: 'ç',
  Ccedil: 'Ç',
};

export function decodificarEntidadesHtml(texto: string): string {
  return texto.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (orig, corpo: string) => {
    if (corpo.startsWith('#x') || corpo.startsWith('#X')) {
      const code = Number.parseInt(corpo.slice(2), 16);
      if (Number.isFinite(code) && code > 0 && code <= 0x10ffff) {
        return code === 0xa0 ? ' ' : String.fromCodePoint(code);
      }
      return orig;
    }
    if (corpo.startsWith('#')) {
      const code = Number.parseInt(corpo.slice(1), 10);
      if (Number.isFinite(code) && code > 0 && code <= 0x10ffff) {
        return code === 0xa0 ? ' ' : String.fromCodePoint(code);
      }
      return orig;
    }
    return ENTIDADES_NOMEADAS[corpo] ?? orig;
  });
}

const REGEX_CABECALHO_INSTITUCIONAL =
  /^(?:C[ÂA]MARA\s+DOS\s+DEPUTADOS|SENADO\s+FEDERAL|CONGRESSO\s+NACIONAL|Centro\s+de\s+Documenta[çc][ãa]o\s+e\s+Informa[çc][ãa]o|Secretaria\s+de\s+Editora[çc][ãa]o|Este\s+texto\s+n[ãa]o\s+substitui\s+o\s+publicado\s+no\s+Di[áa]rio\s+Oficial.*)$/i;

const REGEX_FECHO_PROMULGACAO =
  /^(?:Bras[íi]lia|Rio\s+de\s+Janeiro),\s*\d{1,2}(?:º|°)?\s+de\s+[a-zçãõáéíóú]+\s+de\s+\d{4}(?:[;,.]|$)/i;

/**
 * Converte HTML compilado oficial do Senado Federal / Normas.leg.br em texto
 * jurídico limpo e estruturado por linha, preservando artigos, parágrafos,
 * incisos, alíneas e divisões hierárquicas completas para o parser local.
 */
export function converterHtmlSenadoParaTextoLegal(html: string): string {
  if (!html || typeof html !== 'string') return '';

  // Isola o conteúdo dentro de <body> quando presente
  const bodyMatch = html.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
  let bruto = bodyMatch ? bodyMatch[1] : html;

  // Remove comentários (incluindo condicionais do Word/Aspose) e blocos não textuais
  bruto = bruto
    .replace(/<!--\[if[\s\S]*?<!\[endif\]-->/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(?:head|script|style|noscript|xml|svg|o:DocumentProperties)\b[^>]*>[\s\S]*?<\/(?:head|script|style|noscript|xml|svg|o:DocumentProperties)>/gi, '')
    // Descarta trechos riscados caso alguma versão antiga contenha <strike>, <s> ou <del>
    .replace(/<(?:strike|s|del)\b[^>]*>[\s\S]*?<\/(?:strike|s|del)>/gi, '');

  // Converte quebras e fronteiras de blocos em \n, mantendo tags inline sem espaços extras
  bruto = bruto
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|h[1-6]|div|li|tr|blockquote|section|article|header|footer|table)>/gi, '\n')
    .replace(/<(?:p|h[1-6]|div|li|tr|blockquote|section|article)\b[^>]*>/gi, '\n')
    .replace(/<\/(?:td|th)>/gi, ' ')
    .replace(/<[^>]+>/g, '');

  const decodificado = decodificarEntidadesHtml(bruto)
    .replace(/\r\n?/g, '\n')
    .replace(/\u00a0/g, ' ');

  const linhas = decodificado
    .split('\n')
    .map((l) =>
      l
        .replace(/[ \t]+/g, ' ')
        .replace(/\b(Art\.?\s*\d+(?:\.\d+)?)\s+([º°o])(?=\s|$|-)/gi, '$1$2')
        .replace(/(§\s*\d+)\s+([º°o])(?=\s|$|-)/gi, '$1$2')
        .replace(/^\s*(\d+)\s+([º°])(?=\s|$)/g, '$1$2')
        .trim()
    )
    .filter((l) => l.length > 0 && !REGEX_CABECALHO_INSTITUCIONAL.test(l));

  // Remove eventual rodapé de assinatura/promulgação apenas na cauda do documento
  // para não anexar nomes de autoridades ao texto do último artigo.
  let indiceCorteFim = linhas.length;
  const inicioJanelaFim = Math.max(0, linhas.length - 45);
  for (let i = inicioJanelaFim; i < linhas.length; i++) {
    if (REGEX_FECHO_PROMULGACAO.test(linhas[i])) {
      indiceCorteFim = i;
      break;
    }
  }

  return linhas.slice(0, indiceCorteFim).join('\n').trim();
}
