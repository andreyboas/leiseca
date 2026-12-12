import { describe, expect, it, vi } from 'vitest';
import type { Anotacao, Artigo, Codigo, Grifo } from '@/src/types/domain';

const registrosPdfMapa = {
  opcoesConstructor: null as { orientation?: string; unit?: string; format?: string } | null,
  retangulos: [] as Array<{ x: number; y: number; w: number; h: number; style?: string; fillRgb?: number[] }>,
  imagens: [] as Array<{ x: number; y: number; w: number; h: number; opacidade?: number }>,
  textos: [] as Array<{ texto: string; x: number; y: number; align?: string; opacidade?: number }>,
  links: [] as Array<{ url?: string; x: number; y: number; w: number; h: number }>,
  iconesArredondados: [] as Array<{ x: number; y: number; w: number; h: number }>,
};

vi.mock('jspdf', () => {
  class MockGState {
    opacity: number;
    constructor(params: { opacity?: number }) {
      this.opacity = params.opacity ?? 1;
    }
  }
  class MockJsPdfMapa {
    private ultimoFill: number[] = [];
    private opacidadeAtual = 1;
    internal = {
      pageSize: {
        getWidth: () => 841.89,
        getHeight: () => 595.28,
      },
    };
    constructor(opts?: { orientation?: string; unit?: string; format?: string }) {
      registrosPdfMapa.opcoesConstructor = opts ?? null;
      registrosPdfMapa.retangulos = [];
      registrosPdfMapa.imagens = [];
      registrosPdfMapa.textos = [];
      registrosPdfMapa.links = [];
      registrosPdfMapa.iconesArredondados = [];
    }
    setFont() {}
    setFontSize() {}
    setTextColor() {}
    setDrawColor() {}
    setLineWidth() {}
    setGState(estado: { opacity?: number }) {
      this.opacidadeAtual = estado?.opacity ?? 1;
    }
    setFillColor(r: number, g: number, b: number) {
      this.ultimoFill = [r, g, b];
    }
    rect(x: number, y: number, w: number, h: number, style?: string) {
      registrosPdfMapa.retangulos.push({
        x,
        y,
        w,
        h,
        style,
        fillRgb: [...this.ultimoFill],
      });
    }
    roundedRect(x: number, y: number, w: number, h: number) {
      registrosPdfMapa.iconesArredondados.push({ x, y, w, h });
    }
    circle() {}
    line() {}
    addImage(_data: string, _fmt: string, x: number, y: number, w: number, h: number) {
      registrosPdfMapa.imagens.push({ x, y, w, h, opacidade: this.opacidadeAtual });
    }
    getTextWidth(texto: string) {
      return String(texto).length * 4.5;
    }
    splitTextToSize(texto: string) {
      return [String(texto)];
    }
    link(x: number, y: number, w: number, h: number, opts?: { url?: string }) {
      registrosPdfMapa.links.push({ x, y, w, h, url: opts?.url });
    }
    text(texto: string | string[], x: number, y: number, opts?: { align?: string }) {
      const linha = Array.isArray(texto) ? texto[0] : texto;
      registrosPdfMapa.textos.push({
        texto: String(linha),
        x,
        y,
        align: opts?.align,
        opacidade: this.opacidadeAtual,
      });
    }
    output() {
      return new Blob(['mock-mindmap-pdf'], { type: 'application/pdf' });
    }
  }
  return { jsPDF: MockJsPdfMapa, GState: MockGState };
});

import {
  calcularEnquadramentoMapaPdf,
  calcularGeometriaConexao,
  criarMapaMentalModelo,
  estimarDimensoesNo,
  gerarMapaDeCodigo,
  gerarNomeArquivoMapaMental,
  gerarPdfMapaMental,
  organizarLayoutMapaMental,
  sugerirPosicaoFilho,
} from '../mindMapHelpers';

describe('Utilitários de Mapas Mentais', () => {
  it('cria mapa em branco e mapa modelo jurídico estruturado sem sobreposição', () => {
    const branco = criarMapaMentalModelo('em_branco', 'Direito Constitucional');
    expect(branco.nos).toHaveLength(1);
    expect(branco.conexoes).toHaveLength(0);
    expect(branco.nos[0].titulo).toBe('Direito Constitucional');

    const modelo = criarMapaMentalModelo('estrutura_artigo', 'Habeas Corpus');
    expect(modelo.nos).toHaveLength(6);
    expect(modelo.conexoes).toHaveLength(5);

    for (let i = 0; i < modelo.nos.length; i++) {
      for (let j = i + 1; j < modelo.nos.length; j++) {
        const a = modelo.nos[i];
        const b = modelo.nos[j];
        const da = estimarDimensoesNo(a);
        const db = estimarDimensoesNo(b);
        const sobrepoe = !(
          a.x + da.largura <= b.x ||
          b.x + db.largura <= a.x ||
          a.y + da.altura <= b.y ||
          b.y + db.altura <= a.y
        );
        expect(sobrepoe).toBe(false);
      }
    }
  });

  it('sugere posição de filho sem colidir com nós já posicionados', () => {
    const mapa = criarMapaMentalModelo('em_branco', 'Raiz');
    const raiz = mapa.nos[0];

    const pos1 = sugerirPosicaoFilho(mapa.nos, mapa.conexoes, raiz);
    const filho1 = { ...raiz, id: 'f1', titulo: 'Filho 1', x: pos1.x, y: pos1.y };
    const nos = [...mapa.nos, filho1];
    const conexoes = [
      { id: 'c1', origemId: raiz.id, destinoId: 'f1', estilo: 'solida' as const },
    ];

    const pos2 = sugerirPosicaoFilho(nos, conexoes, raiz);
    expect(pos2.x !== pos1.x || pos2.y !== pos1.y).toBe(true);
  });

  it('calcula curva Bézier entre bordas dos nós conectados', () => {
    const mapa = criarMapaMentalModelo('estrutura_artigo', 'Controle');
    const raiz = mapa.nos[0];
    const filho = mapa.nos[1];
    const geom = calcularGeometriaConexao(raiz, filho);

    expect(geom.path.startsWith('M ')).toBe(true);
    expect(geom.path).toContain(' C ');
    expect(Number.isFinite(geom.meioX)).toBe(true);
    expect(Number.isFinite(geom.meioY)).toBe(true);
  });

  it('organiza nós soltos e árvores conectadas sem sobreposições', () => {
    const nos = [
      {
        id: 'n1',
        titulo: 'Central',
        x: 0,
        y: 0,
        cor: 'azul' as const,
        forma: 'destaque' as const,
      },
      {
        id: 'n2',
        titulo: 'Ramo A',
        x: 0,
        y: 0,
        cor: 'verde' as const,
        forma: 'cartao' as const,
      },
      {
        id: 'n3',
        titulo: 'Ramo B',
        x: 0,
        y: 0,
        cor: 'rosa' as const,
        forma: 'cartao' as const,
      },
      {
        id: 'n4',
        titulo: 'Nó livre',
        x: 0,
        y: 0,
        cor: 'neutro' as const,
        forma: 'retangulo' as const,
      },
    ];
    const conexoes = [
      { id: 'e1', origemId: 'n1', destinoId: 'n2', estilo: 'solida' as const },
      { id: 'e2', origemId: 'n1', destinoId: 'n3', estilo: 'solida' as const },
    ];

    const organizados = organizarLayoutMapaMental(nos, conexoes);
    expect(organizados).toHaveLength(4);
    for (let i = 0; i < organizados.length; i++) {
      for (let j = i + 1; j < organizados.length; j++) {
        const a = organizados[i];
        const b = organizados[j];
        const da = estimarDimensoesNo(a);
        const db = estimarDimensoesNo(b);
        const sobrepoe = !(
          a.x + da.largura <= b.x ||
          b.x + db.largura <= a.x ||
          a.y + da.altura <= b.y ||
          b.y + db.altura <= a.y
        );
        expect(sobrepoe).toBe(false);
      }
    }
  });

  it('gera mapa mental a partir de código priorizando artigos com grifos e anotações', () => {
    const codigo: Codigo = {
      id: 'cod_cf',
      nome: 'Constituição Federal',
      sigla: 'CF/88',
      ordem: 0,
      totalArtigos: 2,
      criadoEm: Date.now(),
      atualizadoEm: Date.now(),
      syncVersion: 1,
    };

    const artigos: Artigo[] = [
      {
        id: 'art_1',
        codigoId: 'cod_cf',
        numero: '1º',
        numeroSort: 1,
        ordem: 0,
        hierarquia: {},
        blocos: [{ id: 'b1', tipo: 'caput', rotulo: 'caput', nivel: 0, texto: 'Fundamentos' }],
        textoIntegral: 'Fundamentos',
        favorito: false,
        atualizadoEm: Date.now(),
      },
      {
        id: 'art_5',
        codigoId: 'cod_cf',
        numero: '5º',
        numeroSort: 5,
        ordem: 1,
        hierarquia: {},
        epigrafe: 'Direitos Fundamentais',
        blocos: [
          {
            id: 'b5',
            tipo: 'caput',
            rotulo: 'caput',
            nivel: 0,
            texto: 'Todos são iguais perante a lei.',
          },
        ],
        textoIntegral: 'Todos são iguais perante a lei.',
        favorito: false,
        atualizadoEm: Date.now(),
      },
    ];

    const grifos: Grifo[] = [
      {
        id: 'g1',
        codigoId: 'cod_cf',
        artigoId: 'art_5',
        blocoId: 'b5',
        corId: 'rosa',
        inicio: 0,
        fim: 31,
        trecho: 'Todos são iguais perante a lei.',
        contextoAntes: '',
        contextoDepois: '',
        criadoEm: Date.now(),
        atualizadoEm: Date.now(),
      },
    ];

    const anotacoes: Anotacao[] = [
      {
        id: 'a1',
        codigoId: 'cod_cf',
        artigoId: 'art_5',
        blocoId: 'b5',
        conteudoHtml: '<p>Isonomia formal e material</p>',
        conteudoTexto: 'Isonomia formal e material',
        tags: [],
        corId: 'amarelo',
        criadoEm: Date.now(),
        atualizadoEm: Date.now(),
      },
    ];

    const mapa = gerarMapaDeCodigo(codigo, artigos, grifos, anotacoes);
    expect(mapa.codigoId).toBe('cod_cf');
    // Central + Art. 5º + Nota vinculada (Art. 1º sem marcação foi preterido pois há artigo marcado)
    expect(mapa.nos).toHaveLength(3);
    const noArt5 = mapa.nos.find((n) => n.artigoId === 'art_5' && n.forma === 'cartao');
    expect(noArt5).toBeDefined();
    expect(noArt5!.cor).toBe('rosa');
    expect(noArt5!.artigoRotulo).toContain('CF/88');
  });

  it('calcula enquadramento centralizado na área útil em paisagem preservando proporção', () => {
    const areaX = 34;
    const areaY = 120;
    const areaW = 773.89;
    const areaH = 449.28;

    // Mapa grande e largo: deve reduzir proporcionalmente e permanecer centralizado
    const largo = calcularEnquadramentoMapaPdf(1400, 600, areaX, areaY, areaW, areaH);
    expect(largo.largura).toBeLessThanOrEqual(areaW + 0.01);
    expect(largo.altura).toBeLessThanOrEqual(areaH + 0.01);
    expect(largo.largura / largo.altura).toBeCloseTo(1400 / 600, 3);
    expect(largo.x + largo.largura / 2).toBeCloseTo(areaX + areaW / 2, 2);
    expect(largo.y + largo.altura / 2).toBeCloseTo(areaY + areaH / 2, 2);

    // Mapa compacto: não estica além do limite confortável e fica exatamente no centro
    const compacto = calcularEnquadramentoMapaPdf(320, 180, areaX, areaY, areaW, areaH);
    expect(compacto.escala).toBeLessThanOrEqual(1.08);
    expect(compacto.x + compacto.largura / 2).toBeCloseTo(areaX + areaW / 2, 2);
    expect(compacto.y + compacto.altura / 2).toBeCloseTo(areaY + areaH / 2, 2);
  });

  it('gera PDF do mapa mental em formato paisagem, fundo branco, logo e link do site', () => {
    const mapa = criarMapaMentalModelo('estrutura_artigo', 'Controle de Constitucionalidade');
    const blob = gerarPdfMapaMental(mapa, {
      dataUrl: 'data:image/png;base64,iVBORw0KGgo=',
      larguraPx: 1610,
      alturaPx: 209,
    });

    expect(blob.type).toBe('application/pdf');
    expect(registrosPdfMapa.opcoesConstructor?.orientation).toBe('landscape');
    expect(registrosPdfMapa.opcoesConstructor?.format).toBe('a4');

    // Fundo branco explícito cobrindo toda a folha paisagem
    const fundo = registrosPdfMapa.retangulos[0];
    expect(fundo).toBeDefined();
    expect(fundo.fillRgb).toEqual([255, 255, 255]);
    expect(fundo.w).toBeCloseTo(841.89, 1);
    expect(fundo.h).toBeCloseTo(595.28, 1);

    // Logo justificada à esquerda e site + Instagram no canto direito com opacidade reduzida
    expect(registrosPdfMapa.imagens).toHaveLength(1);
    const logo = registrosPdfMapa.imagens[0];
    expect(logo.x).toBe(34);
    expect(logo.y).toBe(22);
    expect(logo.opacidade).toBeLessThan(0.6);

    const linkTexto = registrosPdfMapa.textos.find(
      (t) => t.texto === 'estudodeleiseca.com.br' && t.align === 'right'
    );
    expect(linkTexto).toBeDefined();
    expect(linkTexto!.opacidade).toBeLessThan(0.6);
    expect(registrosPdfMapa.links.some((l) => l.url === 'https://estudodeleiseca.com.br')).toBe(true);
    expect(registrosPdfMapa.links.some((l) => l.url === 'https://instagram.com/estudodeleiseca')).toBe(true);
    expect(registrosPdfMapa.iconesArredondados.length).toBeGreaterThanOrEqual(2);
    expect(registrosPdfMapa.textos.some((t) => t.texto === '@estudodeleiseca')).toBe(true);
    expect(registrosPdfMapa.textos.some((t) => t.texto.includes('Instagram:'))).toBe(false);

    // Rodapé inferior com site, ícone/@handle e contagem de páginas
    expect(
      registrosPdfMapa.textos.some((t) => t.texto === 'Página 1 de 1' && t.align === 'right' && t.y > 570)
    ).toBe(true);

    // Título centralizado após espaço de pelo menos duas linhas (~30pt) e opacidade normal restaurada
    const titulo = registrosPdfMapa.textos.find((t) =>
      t.texto.includes('Controle de Constitucionalidade')
    );
    expect(titulo).toBeDefined();
    expect(titulo!.align).toBe('center');
    expect(titulo!.opacidade).toBe(1);
    expect(titulo!.x).toBeCloseTo(841.89 / 2, 1);
    expect(titulo!.y - (logo.y + logo.h)).toBeGreaterThanOrEqual(28);
  });

  it('gera nome do arquivo de mapa mental em PNG e PDF terminando com Lei Seca', () => {
    expect(gerarNomeArquivoMapaMental('Controle de Constitucionalidade', 'pdf')).toBe(
      'Controle de Constitucionalidade - Lei Seca.pdf'
    );
    expect(gerarNomeArquivoMapaMental('Direitos e Garantias', 'png')).toBe(
      'Direitos e Garantias - Lei Seca.png'
    );
    expect(gerarNomeArquivoMapaMental('', 'pdf')).toBe('Mapa Mental - Lei Seca.pdf');
  });
});
