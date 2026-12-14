import { describe, expect, it, vi } from 'vitest';
import type { Anotacao, Artigo, Codigo, Colecao, CorConfig, Grifo } from '@/src/types/domain';
import { prepararDadosExportacaoCaderno } from '@/src/utils/cadernoHelpers';

const registrosPdf = {
  chamadasText: [] as Array<{
    pagina: number;
    texto: string;
    x: number;
    y: number;
    align?: string;
    opacidade?: number;
    estilo?: string;
  }>,
  addPageCount: 0,
  linhasDesenhadas: [] as Array<{ pagina: number; x1: number; y1: number; x2: number; y2: number }>,
  imagensAdicionadas: [] as Array<{
    pagina: number;
    formato: string;
    x: number;
    y: number;
    w: number;
    h: number;
    opacidade?: number;
  }>,
  linksAdicionados: [] as Array<{ pagina: number; url?: string; x: number; y: number; w: number; h: number }>,
  opacidadesAplicadas: [] as number[],
  iconesArredondados: [] as Array<{ pagina: number; x: number; y: number; w: number; h: number }>,
  circulosDesenhados: [] as Array<{ pagina: number; x: number; y: number; r: number }>,
};

vi.mock('jspdf', () => {
  class MockGState {
    opacity: number;
    constructor(params: { opacity?: number }) {
      this.opacity = params.opacity ?? 1;
    }
  }
  class MockJsPDF {
    private paginaAtual = 1;
    private totalPaginas = 1;
    private opacidadeAtual = 1;
    private estiloFonteAtual = 'normal';
    internal = {
      pageSize: {
        getWidth: () => 595.28,
        getHeight: () => 841.89,
      },
    };
    constructor() {
      registrosPdf.chamadasText = [];
      registrosPdf.addPageCount = 0;
      registrosPdf.linhasDesenhadas = [];
      registrosPdf.imagensAdicionadas = [];
      registrosPdf.linksAdicionados = [];
      registrosPdf.opacidadesAplicadas = [];
      registrosPdf.iconesArredondados = [];
      registrosPdf.circulosDesenhados = [];
    }
    setFont(_familia: string, estilo = 'normal') {
      this.estiloFonteAtual = estilo;
    }
    setFontSize() {}
    setTextColor() {}
    setFillColor() {}
    setDrawColor() {}
    setLineWidth() {}
    setGState(estado: { opacity?: number }) {
      this.opacidadeAtual = estado?.opacity ?? 1;
      registrosPdf.opacidadesAplicadas.push(this.opacidadeAtual);
    }
    rect() {}
    roundedRect(x: number, y: number, w: number, h: number) {
      registrosPdf.iconesArredondados.push({ pagina: this.paginaAtual, x, y, w, h });
    }
    circle(x: number, y: number, r: number) {
      registrosPdf.circulosDesenhados.push({ pagina: this.paginaAtual, x, y, r });
    }
    addImage(_data: string, formato: string, x: number, y: number, w: number, h: number) {
      registrosPdf.imagensAdicionadas.push({
        pagina: this.paginaAtual,
        formato,
        x,
        y,
        w,
        h,
        opacidade: this.opacidadeAtual,
      });
    }
    line(x1: number, y1: number, x2: number, y2: number) {
      registrosPdf.linhasDesenhadas.push({
        pagina: this.paginaAtual,
        x1,
        y1,
        x2,
        y2,
      });
    }
    addPage() {
      registrosPdf.addPageCount += 1;
      this.totalPaginas += 1;
      this.paginaAtual = this.totalPaginas;
    }
    getNumberOfPages() {
      return this.totalPaginas;
    }
    setPage(pagina: number) {
      this.paginaAtual = pagina;
    }
    getTextWidth(texto: string) {
      return String(texto).length * 4.5;
    }
    splitTextToSize(texto: string, maxWidth: number) {
      const palavras = String(texto).split(/\s+/);
      const linhas: string[] = [];
      let atual = '';
      for (const p of palavras) {
        const candidata = atual ? `${atual} ${p}` : p;
        if (candidata.length * 4.5 > maxWidth && atual) {
          linhas.push(atual);
          atual = p;
        } else {
          atual = candidata;
        }
      }
      if (atual) linhas.push(atual);
      return linhas.length > 0 ? linhas : [''];
    }
    link(x: number, y: number, w: number, h: number, opts?: { url?: string }) {
      registrosPdf.linksAdicionados.push({
        pagina: this.paginaAtual,
        x,
        y,
        w,
        h,
        url: opts?.url,
      });
    }
    text(texto: string | string[], x: number, y: number, opts?: { align?: string }) {
      const linhas = Array.isArray(texto) ? texto : [texto];
      linhas.forEach((ln, idx) => {
        registrosPdf.chamadasText.push({
          pagina: this.paginaAtual,
          texto: String(ln),
          x,
          y: y + idx * 12,
          align: opts?.align,
          opacidade: this.opacidadeAtual,
          estilo: this.estiloFonteAtual,
        });
      });
    }
    output() {
      return new Blob(['mock-pdf'], { type: 'application/pdf' });
    }
  }
  return { jsPDF: MockJsPDF, GState: MockGState };
});

import {
  extrairBlocosRicosDeNota,
  formatarNotaParaMarkdown,
  gerarDocxEsquematizado,
  gerarMarkdownEsquematizado,
  gerarNomeArquivoExportacao,
  gerarPdfEsquematizado,
  obterTextoAnotacaoPreservandoQuebras,
  prepararDadosExportacao,
} from '../exporters';

const CORES_TESTE: CorConfig[] = [
  {
    id: 'amarelo',
    nome: 'Amarelo',
    significado: 'Regra geral',
    hexBg: '#fef08a',
    hexBgDark: 'rgba(234, 179, 8, 0.32)',
    hexBorder: '#eab308',
    atalho: '1',
  },
  {
    id: 'verde',
    nome: 'Verde',
    significado: 'Palavra-chave',
    hexBg: '#bbf7d0',
    hexBgDark: 'rgba(34, 197, 94, 0.28)',
    hexBorder: '#16a34a',
    atalho: '2',
  },
];

const CODIGO_TESTE: Codigo = {
  id: 'cod_cf',
  nome: 'Constituição Federal',
  sigla: 'CF/88',
  ordem: 0,
  totalArtigos: 14,
  criadoEm: Date.now(),
  atualizadoEm: Date.now(),
  syncVersion: 1,
};

describe('Exportação em PDF em 2 colunas e preservação de quebras', () => {
  it('extrai quebras de linha de anotações HTML com div, p, br e listas', () => {
    const nota: Pick<Anotacao, 'conteudoHtml' | 'conteudoTexto'> = {
      conteudoHtml:
        '<div>Primeira linha</div><div><br></div><div>Segunda linha<br>Terceira linha</div><ul><li>Ponto A</li><li>Ponto B</li></ul>',
      conteudoTexto: 'Primeira linhaSegunda linhaTerceira linha',
    };

    expect(obterTextoAnotacaoPreservandoQuebras(nota)).toBe(
      'Primeira linha\n\nSegunda linha\nTerceira linha\n• Ponto A\n• Ponto B'
    );
  });

  it('inicia artigos na primeira página sem legenda de cores e preenche esquerda depois direita', () => {
    const artigos: Artigo[] = Array.from({ length: 14 }, (_, idx) => ({
      id: `art_${idx + 1}`,
      codigoId: 'cod_cf',
      numero: String(idx + 1),
      numeroSort: idx + 1,
      ordem: idx,
      hierarquia: { titulo: 'Título I' },
      epigrafe: `Artigo ${idx + 1}`,
      blocos: [
        {
          id: `blk_${idx + 1}`,
          tipo: 'caput',
          rotulo: 'caput',
          nivel: 0,
          texto:
            'Todos são iguais perante a lei, sem distinção de qualquer natureza, garantindo-se aos brasileiros e aos estrangeiros residentes no País a inviolabilidade do direito à vida, à liberdade, à igualdade, à segurança e à propriedade.',
        },
      ],
      textoIntegral:
        'Todos são iguais perante a lei, sem distinção de qualquer natureza.',
      favorito: false,
      atualizadoEm: Date.now(),
    }));

    const grifos: Grifo[] = [
      {
        id: 'grf_1',
        codigoId: 'cod_cf',
        artigoId: 'art_1',
        blocoId: 'blk_1',
        corId: 'amarelo',
        inicio: 0,
        fim: 32,
        trecho: 'Todos são iguais perante a lei,',
        contextoAntes: '',
        contextoDepois: '',
        criadoEm: Date.now(),
        atualizadoEm: Date.now(),
      },
    ];

    const anotacoes: Anotacao[] = [
      {
        id: 'not_1',
        codigoId: 'cod_cf',
        artigoId: 'art_1',
        blocoId: 'blk_1',
        conteudoHtml: '<p>Linha 1 da nota</p><p><br></p><p>Linha 2 após espaço</p>',
        conteudoTexto: 'Linha 1 da notaLinha 2 após espaço',
        tags: [],
        criadoEm: Date.now(),
        atualizadoEm: Date.now(),
      },
    ];

    const dados = prepararDadosExportacao(
      CODIGO_TESTE,
      artigos,
      grifos,
      anotacoes,
      CORES_TESTE,
      {
        codigoId: 'cod_cf',
        escopo: 'codigo_inteiro',
        somenteTrechosGrifados: false,
        incluirTextoIntegral: true,
        incluirArtigosSemMarcacoes: true,
        agrupamento: 'ordem_codigo',
        formato: 'pdf',
      }
    );

    const blob = gerarPdfEsquematizado(dados);
    expect(blob.type).toBe('application/pdf');

    // Não deve incluir a legenda de cores de grifo no documento exportado
    const chamadaLegenda = registrosPdf.chamadasText.find((c) =>
      c.texto.includes('Legenda das Cores')
    );
    expect(chamadaLegenda).toBeUndefined();

    // Art. 1 deve começar na página 1 em duas colunas
    const chamadaArt1 = registrosPdf.chamadasText.find(
      (c) => c.texto.includes('Art. 1') && c.pagina === 1
    );
    expect(chamadaArt1).toBeDefined();

    // Página 1 deve usar duas colunas: coluna esquerda (x ~ 34) e coluna direita (x > 290)
    const chamadasPagina1Conteudo = registrosPdf.chamadasText.filter(
      (c) => c.pagina === 1 && c.y >= chamadaArt1!.y - 12
    );
    const temColunaEsquerda = chamadasPagina1Conteudo.some((c) => c.x >= 34 && c.x < 100);
    const temColunaDireita = chamadasPagina1Conteudo.some((c) => c.x > 290);
    expect(temColunaEsquerda).toBe(true);
    expect(temColunaDireita).toBe(true);

    // Anotação deve renderizar as duas linhas separadas (não concatenadas) e com espaço da linha em branco
    const notaLinha1 = registrosPdf.chamadasText.find((c) =>
      c.texto.includes('Linha 1 da nota')
    );
    const notaLinha2 = registrosPdf.chamadasText.find((c) =>
      c.texto.includes('Linha 2 após espaço')
    );
    expect(notaLinha1).toBeDefined();
    expect(notaLinha2).toBeDefined();
    expect(notaLinha2!.y).toBeGreaterThan(notaLinha1!.y + 12);
  });

  it('exporta somente artigos marcados/anotados no modo esquematizado omitindo texto nao marcado', () => {
    const artigos: Artigo[] = [
      {
        id: 'art_1',
        codigoId: 'cod_cf',
        numero: '1º',
        numeroSort: 1,
        ordem: 0,
        hierarquia: { titulo: 'Título I' },
        blocos: [
          {
            id: 'blk_1',
            tipo: 'caput',
            rotulo: 'caput',
            nivel: 0,
            texto: 'Trecho marcado importante. Texto nao marcado deve ficar fora.',
          },
        ],
        textoIntegral: 'Trecho marcado importante. Texto nao marcado deve ficar fora.',
        favorito: false,
        atualizadoEm: Date.now(),
      },
      {
        id: 'art_2',
        codigoId: 'cod_cf',
        numero: '2º',
        numeroSort: 2,
        ordem: 1,
        hierarquia: { titulo: 'Título I' },
        blocos: [
          {
            id: 'blk_2',
            tipo: 'caput',
            rotulo: 'caput',
            nivel: 0,
            texto: 'Artigo completamente sem marcacao alguma.',
          },
        ],
        textoIntegral: 'Artigo completamente sem marcacao alguma.',
        favorito: false,
        atualizadoEm: Date.now(),
      },
      {
        id: 'art_3',
        codigoId: 'cod_cf',
        numero: '3º',
        numeroSort: 3,
        ordem: 2,
        hierarquia: { titulo: 'Título I' },
        blocos: [
          {
            id: 'blk_3',
            tipo: 'caput',
            rotulo: 'caput',
            nivel: 0,
            texto: 'Artigo apenas com anotacao vinculada.',
          },
        ],
        textoIntegral: 'Artigo apenas com anotacao vinculada.',
        favorito: false,
        atualizadoEm: Date.now(),
      },
    ];

    const grifos: Grifo[] = [
      {
        id: 'grf_1',
        codigoId: 'cod_cf',
        artigoId: 'art_1',
        blocoId: 'blk_1',
        corId: 'amarelo',
        inicio: 0,
        fim: 26,
        trecho: 'Trecho marcado importante.',
        contextoAntes: '',
        contextoDepois: '',
        criadoEm: Date.now(),
        atualizadoEm: Date.now(),
      },
    ];

    const anotacoes: Anotacao[] = [
      {
        id: 'not_3',
        codigoId: 'cod_cf',
        artigoId: 'art_3',
        blocoId: 'blk_3',
        conteudoHtml: '<p>Observacao do art 3</p>',
        conteudoTexto: 'Observacao do art 3',
        tags: [],
        criadoEm: Date.now(),
        atualizadoEm: Date.now(),
      },
    ];

    const dados = prepararDadosExportacao(
      CODIGO_TESTE,
      artigos,
      grifos,
      anotacoes,
      CORES_TESTE,
      {
        codigoId: 'cod_cf',
        escopo: 'somente_marcados',
        somenteTrechosGrifados: true,
        incluirTextoIntegral: false,
        incluirArtigosSemMarcacoes: false,
        agrupamento: 'ordem_codigo',
        formato: 'pdf',
      }
    );

    expect(dados.artigosFiltrados.map((a) => a.id)).toEqual(['art_1', 'art_3']);

    gerarPdfEsquematizado(dados);
    const todoTextoPdf = registrosPdf.chamadasText
      .map((c) => c.texto)
      .join(' ')
      .replace(/\s+/g, ' ');
    expect(todoTextoPdf).toContain('Trecho marcado importante.');
    expect(todoTextoPdf).toContain('Observacao do art 3');
    expect(todoTextoPdf).not.toContain('Texto nao marcado deve ficar fora.');
    expect(todoTextoPdf).not.toContain('Artigo completamente sem marcacao alguma.');
  });

  it('exporta hierarquia completa (Parte, Livro, Título e Capítulo) sem cortes no PDF', () => {
    const artigos: Artigo[] = [
      {
        id: 'art_356',
        codigoId: 'cod_cc',
        numero: '356',
        numeroSort: 356,
        ordem: 0,
        hierarquia: {
          parte: 'Parte Especial',
          livro: 'Livro I do Direito das Obrigações',
          titulo: 'Título III Do Adimplemento e Extinção das Obrigações',
          capitulo: 'Capítulo V Da Dação em Pagamento',
        },
        blocos: [
          {
            id: 'blk_356',
            tipo: 'caput',
            rotulo: 'caput',
            nivel: 0,
            texto: 'O credor pode consentir em receber prestação diversa da que lhe é devida.',
          },
        ],
        textoIntegral: 'O credor pode consentir em receber prestação diversa da que lhe é devida.',
        favorito: false,
        atualizadoEm: Date.now(),
      },
    ];

    const grifos: Grifo[] = [
      {
        id: 'grf_356',
        codigoId: 'cod_cc',
        artigoId: 'art_356',
        blocoId: 'blk_356',
        corId: 'amarelo',
        inicio: 0,
        fim: 34,
        trecho: 'O credor pode consentir em receber',
        contextoAntes: '',
        contextoDepois: '',
        criadoEm: Date.now(),
        atualizadoEm: Date.now(),
      },
    ];

    for (const agrupamento of ['ordem_codigo', 'por_cor'] as const) {
      const dados = prepararDadosExportacao(
        { ...CODIGO_TESTE, id: 'cod_cc', nome: 'Código Civil', sigla: 'CC' },
        artigos,
        grifos,
        [],
        CORES_TESTE,
        {
          codigoId: 'cod_cc',
          escopo: 'somente_marcados',
          somenteTrechosGrifados: true,
          incluirTextoIntegral: false,
          incluirArtigosSemMarcacoes: false,
          agrupamento,
          formato: 'pdf',
        }
      );

      gerarPdfEsquematizado(dados);
      const todoTextoPdf = registrosPdf.chamadasText
        .map((c) => c.texto)
        .join(' ')
        .replace(/\s+/g, ' ');

      expect(todoTextoPdf).toContain('Parte Especial');
      expect(todoTextoPdf).toContain('Livro I do Direito das Obrigações');
      expect(todoTextoPdf).toContain('Título III Do Adimplemento e Extinção das Obrigações');
      expect(todoTextoPdf).toContain('Capítulo V Da Dação em Pagamento');
    }
  });

  it('insere a imagem de cabeçalho no topo do PDF justificada à esquerda', () => {
    const artigos: Artigo[] = [
      {
        id: 'art_1',
        codigoId: 'cod_cf',
        numero: '1º',
        numeroSort: 1,
        ordem: 0,
        hierarquia: { titulo: 'Título I' },
        blocos: [
          {
            id: 'blk_1',
            tipo: 'caput',
            rotulo: 'caput',
            nivel: 0,
            texto: 'A República Federativa do Brasil constitui-se em Estado Democrático de Direito.',
          },
        ],
        textoIntegral: 'A República Federativa do Brasil constitui-se em Estado Democrático de Direito.',
        favorito: false,
        atualizadoEm: Date.now(),
      },
    ];

    const dados = prepararDadosExportacao(
      CODIGO_TESTE,
      artigos,
      [],
      [],
      CORES_TESTE,
      {
        codigoId: 'cod_cf',
        escopo: 'codigo_inteiro',
        somenteTrechosGrifados: false,
        incluirTextoIntegral: true,
        incluirArtigosSemMarcacoes: true,
        agrupamento: 'ordem_codigo',
        formato: 'pdf',
      }
    );

    gerarPdfEsquematizado(dados, {
      dataUrl: 'data:image/png;base64,iVBORw0KGgo=',
      larguraPx: 1610,
      alturaPx: 209,
    });

    expect(registrosPdf.imagensAdicionadas).toHaveLength(1);
    const img = registrosPdf.imagensAdicionadas[0];
    expect(img.pagina).toBe(1);
    expect(img.x).toBe(34);
    expect(img.y).toBe(26);
    expect(img.w).toBe(175);
    expect(img.w / img.h).toBeCloseTo(1610 / 209, 1);
    expect(img.opacidade).toBeLessThan(0.6);

    const linkTexto = registrosPdf.chamadasText.find(
      (c) => c.texto === 'estudodeleiseca.com.br' && c.align === 'right'
    );
    expect(linkTexto).toBeDefined();
    expect(linkTexto!.x).toBeCloseTo(595.28 - 34, 1);
    expect(linkTexto!.opacidade).toBeLessThan(0.6);

    const instaCabecalho = registrosPdf.chamadasText.find(
      (c) => c.texto === '@estudodeleiseca' && c.y < 100
    );
    expect(instaCabecalho).toBeDefined();
    expect(instaCabecalho!.opacidade).toBeLessThan(0.6);

    expect(registrosPdf.linksAdicionados.some((l) => l.url === 'https://estudodeleiseca.com.br')).toBe(true);
    expect(registrosPdf.linksAdicionados.some((l) => l.url === 'https://instagram.com/estudodeleiseca')).toBe(true);

    // Logo vetorial do Instagram (quadrado arredondado + 2 círculos) desenhada no cabeçalho e rodapé
    expect(registrosPdf.iconesArredondados.length).toBeGreaterThanOrEqual(2);
    expect(registrosPdf.circulosDesenhados.length).toBeGreaterThanOrEqual(4);

    // Rodapé com link do site, @handle com ícone à esquerda e contagem de páginas à direita
    const siteRodape = registrosPdf.chamadasText.find(
      (c) => c.texto === 'estudodeleiseca.com.br' && c.y > 800
    );
    const instaRodape = registrosPdf.chamadasText.find(
      (c) => c.texto === '@estudodeleiseca' && c.y > 800
    );
    const paginasRodape = registrosPdf.chamadasText.find(
      (c) => c.texto === 'Página 1 de 1' && c.y > 800
    );
    expect(siteRodape).toBeDefined();
    expect(instaRodape).toBeDefined();
    expect(paginasRodape).toBeDefined();
    expect(paginasRodape!.align).toBe('right');
    expect(registrosPdf.chamadasText.some((c) => c.texto.includes('Instagram:'))).toBe(false);

    const subtituloCaderno = registrosPdf.chamadasText.find((c) =>
      c.texto.includes('CADERNO ESQUEMATIZADO')
    );
    expect(subtituloCaderno).toBeDefined();
    expect(subtituloCaderno!.opacidade).toBe(1);
    expect(subtituloCaderno!.y - (img.y + img.h)).toBeGreaterThanOrEqual(24);

    const titulo = registrosPdf.chamadasText.find((c) => c.texto.includes('Constituição Federal'));
    expect(titulo).toBeDefined();
    expect(titulo!.y).toBeGreaterThan(subtituloCaderno!.y);
  });

  it('inclui site e Instagram no cabeçalho e rodapé do Markdown exportado', () => {
    const artigos: Artigo[] = [
      {
        id: 'art_1',
        codigoId: 'cod_cf',
        numero: '1º',
        numeroSort: 1,
        ordem: 0,
        hierarquia: { titulo: 'Título I' },
        blocos: [
          {
            id: 'blk_1',
            tipo: 'caput',
            rotulo: 'caput',
            nivel: 0,
            texto: 'Texto constitucional.',
          },
        ],
        textoIntegral: 'Texto constitucional.',
        favorito: false,
        atualizadoEm: Date.now(),
      },
    ];

    const dados = prepararDadosExportacao(
      CODIGO_TESTE,
      artigos,
      [],
      [],
      CORES_TESTE,
      {
        codigoId: 'cod_cf',
        escopo: 'codigo_inteiro',
        somenteTrechosGrifados: false,
        incluirTextoIntegral: true,
        incluirArtigosSemMarcacoes: true,
        agrupamento: 'ordem_codigo',
        formato: 'markdown',
      }
    );

    const md = gerarMarkdownEsquematizado(dados);
    expect(md).toContain('https://estudodeleiseca.com.br');
    expect(md).toContain('https://instagram.com/estudodeleiseca');
    expect(md).toContain('@estudodeleiseca');
  });

  it('gera nomes de arquivos exportados com o nome do documento seguido de Lei Seca', () => {
    expect(
      gerarNomeArquivoExportacao(
        { nome: 'Constituição Federal de 1988', sigla: 'CF/88' },
        'pdf'
      )
    ).toBe('Constituição Federal de 1988 - Lei Seca.pdf');

    expect(
      gerarNomeArquivoExportacao(
        { nome: 'Código de Processo Civil', sigla: 'CPC' },
        'docx'
      )
    ).toBe('Código de Processo Civil - Lei Seca.docx');

    expect(
      gerarNomeArquivoExportacao({ nome: 'Código Penal', sigla: 'CP' }, 'markdown')
    ).toBe('Código Penal - Lei Seca.md');
  });

  it('exporta caderno específico em Markdown e PDF com notas livres, prefixo de código e marcações isoladas', () => {
    const codPenal: Codigo = {
      id: 'cod_cp',
      nome: 'Código Penal',
      sigla: 'CP',
      ordem: 1,
      totalArtigos: 1,
      criadoEm: Date.now(),
      atualizadoEm: Date.now(),
      syncVersion: 1,
    };

    const arts: Artigo[] = [
      {
        id: 'art_cf_5',
        codigoId: 'cod_cf',
        numero: '5º',
        numeroSort: 5,
        ordem: 0,
        hierarquia: { titulo: 'Título II' },
        blocos: [
          {
            id: 'blk_cf_5',
            tipo: 'caput',
            rotulo: 'caput',
            nivel: 0,
            texto: 'Ninguém será considerado culpado até o trânsito em julgado.',
          },
        ],
        textoIntegral: 'Ninguém será considerado culpado até o trânsito em julgado.',
        favorito: false,
        atualizadoEm: Date.now(),
      },
      {
        id: 'art_cp_1',
        codigoId: 'cod_cp',
        numero: '1º',
        numeroSort: 1,
        ordem: 0,
        hierarquia: { titulo: 'Título I' },
        blocos: [
          {
            id: 'blk_cp_1',
            tipo: 'caput',
            rotulo: 'caput',
            nivel: 0,
            texto: 'Não há crime sem lei anterior que o defina.',
          },
        ],
        textoIntegral: 'Não há crime sem lei anterior que o defina.',
        favorito: false,
        atualizadoEm: Date.now(),
      },
    ];

    const grifos: Grifo[] = [
      {
        id: 'grf_isolado',
        codigoId: 'cod_cp',
        artigoId: 'art_cp_1',
        blocoId: 'blk_cp_1',
        corId: 'amarelo',
        inicio: 0,
        fim: 26,
        trecho: 'Não há crime sem lei anterior',
        contextoAntes: '',
        contextoDepois: '',
        criadoEm: Date.now(),
        atualizadoEm: Date.now(),
      },
      {
        id: 'grf_outra_materia',
        codigoId: 'cod_cf',
        artigoId: 'art_cf_5',
        blocoId: 'blk_cf_5',
        corId: 'amarelo',
        inicio: 0,
        fim: 20,
        trecho: 'Ninguém será considerado',
        contextoAntes: '',
        contextoDepois: '',
        criadoEm: Date.now(),
        atualizadoEm: Date.now(),
      },
    ];

    const anotacoes: Anotacao[] = [
      {
        id: 'not_isolada',
        codigoId: 'cod_cf',
        artigoId: 'art_cf_5',
        conteudoHtml: '<p>Presunção de inocência aplicada ao processo penal</p>',
        conteudoTexto: 'Presunção de inocência aplicada ao processo penal',
        tags: [],
        criadoEm: Date.now(),
        atualizadoEm: Date.now(),
      },
      {
        id: 'not_excluida',
        codigoId: 'cod_cf',
        artigoId: 'art_cf_5',
        conteudoHtml: '<p>Nota de outro caderno não vinculada</p>',
        conteudoTexto: 'Nota de outro caderno não vinculada',
        tags: [],
        criadoEm: Date.now(),
        atualizadoEm: Date.now(),
      },
    ];

    const caderno: Colecao = {
      id: 'cad_penal_1',
      nome: 'Direito Penal — Parte Geral',
      descricao: 'Princípios penais e constitucionais',
      cor: '#9f1239',
      artigoIds: ['art_cf_5', 'art_cp_1'],
      grifoIds: ['grf_isolado'],
      anotacaoIds: ['not_isolada'],
      notasLivres: [
        {
          id: 'nl_1',
          titulo: 'Síntese Inicial',
          conteudoHtml: '<p>Anterioridade e legalidade estrita.</p>',
          conteudoTexto: 'Anterioridade e legalidade estrita.',
          jurisprudencia: 'Súmula Vinculante 14',
          criadoEm: Date.now(),
          atualizadoEm: Date.now(),
        },
      ],
      incluirTodasMarcacoesDosArtigos: false,
      criadoEm: Date.now(),
      atualizadoEm: Date.now(),
    };

    const dados = prepararDadosExportacaoCaderno(
      caderno,
      {
        codigos: [CODIGO_TESTE, codPenal],
        artigos: arts,
        grifos,
        anotacoes,
      },
      CORES_TESTE,
      {
        escopo: 'codigo_inteiro',
        somenteTrechosGrifados: false,
        incluirTextoIntegral: true,
        incluirArtigosSemMarcacoes: true,
        agrupamento: 'ordem_codigo',
        formato: 'markdown',
      }
    );

    const md = gerarMarkdownEsquematizado(dados);
    expect(md).toContain('# Direito Penal — Parte Geral');
    expect(md).toContain('Caderno específico exportado via Estudo de Lei Seca');
    expect(md).toContain('Anotações e Resumos do Caderno');
    expect(md).toContain('Síntese Inicial');
    expect(md).toContain('Anterioridade e legalidade estrita.');
    expect(md).toContain('Súmula Vinculante 14');
    expect(md).toContain('## CF/88 · Art. 5º');
    expect(md).toContain('## CP · Art. 1º');
    expect(md).toContain('Presunção de inocência aplicada ao processo penal');
    expect(md).not.toContain('Nota de outro caderno não vinculada');
    expect(md).toContain('https://estudodeleiseca.com.br');
    expect(md).toContain('@estudodeleiseca');

    const pdfBlob = gerarPdfEsquematizado(dados);
    expect(pdfBlob.type).toBe('application/pdf');
    const todoTextoPdf = registrosPdf.chamadasText
      .map((c) => c.texto)
      .join(' ')
      .replace(/\s+/g, ' ');
    expect(todoTextoPdf).toContain('CADERNO ESPECÍFICO');
    expect(todoTextoPdf).toContain('Direito Penal');
    expect(todoTextoPdf).toContain('Anterioridade e legalidade estrita.');
    expect(todoTextoPdf).toContain('CF/88 · Art. 5º');
    expect(todoTextoPdf).toContain('CP · Art. 1º');
    expect(todoTextoPdf).toContain('Presunção de inocência aplicada ao processo penal');
    expect(todoTextoPdf).not.toContain('Nota de outro caderno não vinculada');
  });

  it('preserva negrito, itálico, sublinhado, tachado e listas em notas do caderno e comentários ao exportar Markdown, PDF e DOCX', async () => {
    const htmlRicoNota =
      '<p>Regra com <b>negrito importante</b>, <i>itálico</i>, <b><i>ambos</i></b>, <u>sublinhado</u> e <s>tachado</s>.</p>' +
      '<ul><li><b>Item A:</b> primeiro ponto</li><li>Segundo ponto</li></ul>' +
      '<ol><li>Passo um</li><li>Passo dois</li></ol>';

    const blocos = extrairBlocosRicosDeNota({
      conteudoHtml: htmlRicoNota,
      conteudoTexto: 'fallback',
    });
    expect(blocos.some((b) => b.runs.some((r) => r.negrito && r.texto.includes('negrito importante')))).toBe(true);
    expect(blocos.some((b) => b.runs.some((r) => r.italico && r.texto.includes('itálico')))).toBe(true);
    expect(blocos.some((b) => b.runs.some((r) => r.negrito && r.italico && r.texto.includes('ambos')))).toBe(true);
    expect(blocos.some((b) => b.tipo === 'item_lista' && !b.ordenado && b.runs.some((r) => r.negrito && r.texto.includes('Item A:')))).toBe(true);
    expect(blocos.some((b) => b.tipo === 'item_lista' && b.ordenado && b.indiceOrdenado === 2)).toBe(true);

    const mdFormatado = formatarNotaParaMarkdown({
      conteudoHtml: htmlRicoNota,
      conteudoTexto: 'fallback',
    });
    expect(mdFormatado).toContain('**negrito importante**');
    expect(mdFormatado).toContain('*itálico*');
    expect(mdFormatado).toContain('***ambos***');
    expect(mdFormatado).toContain('<u>sublinhado</u>');
    expect(mdFormatado).toContain('~~tachado~~');
    expect(mdFormatado).toContain('- **Item A:** primeiro ponto');
    expect(mdFormatado).toContain('1. Passo um');
    expect(mdFormatado).toContain('2. Passo dois');

    const arts: Artigo[] = [
      {
        id: 'art_1',
        codigoId: 'cod_cf',
        numero: '1º',
        numeroSort: 1,
        ordem: 0,
        hierarquia: { titulo: 'Título I' },
        blocos: [
          {
            id: 'blk_1',
            tipo: 'caput',
            rotulo: 'caput',
            nivel: 0,
            texto: 'Todo poder emana do povo.',
          },
        ],
        textoIntegral: 'Todo poder emana do povo.',
        favorito: false,
        atualizadoEm: Date.now(),
      },
    ];

    const anotacoes: Anotacao[] = [
      {
        id: 'not_rica',
        codigoId: 'cod_cf',
        artigoId: 'art_1',
        conteudoHtml: '<p>Comentário com <strong>destaque forte</strong> e <em>observação</em>.</p><ul><li>Primeiro item</li></ul>',
        conteudoTexto: 'Comentário com destaque forte e observação. Primeiro item',
        tags: [],
        criadoEm: Date.now(),
        atualizadoEm: Date.now(),
      },
    ];

    const caderno: Colecao = {
      id: 'cad_rico',
      nome: 'Caderno Formatado',
      artigoIds: ['art_1'],
      notasLivres: [
        {
          id: 'nl_rico',
          titulo: 'Resumo Formatado',
          conteudoHtml: htmlRicoNota,
          conteudoTexto: 'texto plano',
          criadoEm: Date.now(),
          atualizadoEm: Date.now(),
        },
      ],
      incluirTodasMarcacoesDosArtigos: true,
      criadoEm: Date.now(),
      atualizadoEm: Date.now(),
    };

    const dados = prepararDadosExportacaoCaderno(
      caderno,
      {
        codigos: [CODIGO_TESTE],
        artigos: arts,
        grifos: [],
        anotacoes,
      },
      CORES_TESTE,
      {
        escopo: 'codigo_inteiro',
        somenteTrechosGrifados: false,
        incluirTextoIntegral: true,
        incluirArtigosSemMarcacoes: true,
        agrupamento: 'ordem_codigo',
        formato: 'markdown',
      }
    );

    const md = gerarMarkdownEsquematizado(dados);
    expect(md).toContain('**negrito importante**');
    expect(md).toContain('**destaque forte**');
    expect(md).toContain('*observação*');

    const pdfBlob = gerarPdfEsquematizado({ ...dados, opcoes: { ...dados.opcoes, formato: 'pdf' } });
    expect(pdfBlob.type).toBe('application/pdf');

    const temNegritoNotaLivre = registrosPdf.chamadasText.some(
      (c) => c.estilo === 'bold' && c.texto.includes('negrito')
    );
    const temItalicoNotaLivre = registrosPdf.chamadasText.some(
      (c) => c.estilo === 'italic' && c.texto.includes('itálico')
    );
    const temBoldItalic = registrosPdf.chamadasText.some(
      (c) => c.estilo === 'bolditalic' && c.texto.includes('ambos')
    );
    const temNegritoComentario = registrosPdf.chamadasText.some(
      (c) => c.estilo === 'bold' && c.texto.includes('destaque')
    );
    const temItalicoComentario = registrosPdf.chamadasText.some(
      (c) => c.estilo === 'italic' && c.texto.includes('observação')
    );
    const temListaCaderno = registrosPdf.chamadasText.some((c) => c.texto.includes('•'));

    expect(temNegritoNotaLivre).toBe(true);
    expect(temItalicoNotaLivre).toBe(true);
    expect(temBoldItalic).toBe(true);
    expect(temNegritoComentario).toBe(true);
    expect(temItalicoComentario).toBe(true);
    expect(temListaCaderno).toBe(true);

    // Garante que exportação DOCX com notas e comentários formatados gera Blob válido
    const docxBlob = await gerarDocxEsquematizado({
      ...dados,
      opcoes: { ...dados.opcoes, formato: 'docx' },
    });
    expect(docxBlob).toBeInstanceOf(Blob);
    expect(docxBlob.size).toBeGreaterThan(0);
  });
});
