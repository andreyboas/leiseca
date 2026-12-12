import { GState, jsPDF } from 'jspdf';
import {
  INSTAGRAM_HANDLE,
  INSTAGRAM_URL,
  SITE_LABEL,
  SITE_URL,
} from '@/src/config/siteBrand';
import {
  carregarImagemCabecalhoPdf,
  desenharLogoInstagramPdf,
  type ImagemCabecalhoPdf,
} from '@/src/export/exporters';
import type {
  Anotacao,
  Artigo,
  Codigo,
  ConexaoMapaMental,
  CorNoMapaMental,
  FormaNoMapaMental,
  Grifo,
  MapaMental,
  NoMapaMental,
  TemaLeitura,
} from '@/src/types/domain';
import { formatarNomeArquivoLeiSeca, sanitizarNomeArquivo } from '@/src/utils/security';
import { formatarDataBR, formatarRotuloUnidade } from '@/src/utils/studyHelpers';

export interface EstiloCorNo {
  id: CorNoMapaMental;
  nome: string;
  swatchHex: string;
  claro: { bg: string; border: string; text: string };
  escuro: { bg: string; border: string; text: string };
  sepia: { bg: string; border: string; text: string };
}

export const CORES_NO_MAPA: EstiloCorNo[] = [
  {
    id: 'neutro',
    nome: 'Neutro',
    swatchHex: '#64748b',
    claro: { bg: '#ffffff', border: '#cbd5e1', text: '#0f172a' },
    escuro: { bg: '#1e293b', border: '#475569', text: '#f1f5f9' },
    sepia: { bg: '#fbf8f1', border: '#d6c7ad', text: '#2d2418' },
  },
  {
    id: 'azul',
    nome: 'Azul (Base / Regra)',
    swatchHex: '#2563eb',
    claro: { bg: '#eff6ff', border: '#3b82f6', text: '#1e3a8a' },
    escuro: { bg: '#172554', border: '#60a5fa', text: '#dbeafe' },
    sepia: { bg: '#edf3f8', border: '#3b82f6', text: '#1e3a8a' },
  },
  {
    id: 'verde',
    nome: 'Verde (Requisitos)',
    swatchHex: '#16a34a',
    claro: { bg: '#f0fdf4', border: '#22c55e', text: '#14532d' },
    escuro: { bg: '#052e16', border: '#4ade80', text: '#dcfce7' },
    sepia: { bg: '#eef6ee', border: '#22c55e', text: '#14532d' },
  },
  {
    id: 'amarelo',
    nome: 'Amarelo (Atenção / Prazos)',
    swatchHex: '#ca8a04',
    claro: { bg: '#fefce8', border: '#eab308', text: '#713f12' },
    escuro: { bg: '#422006', border: '#facc15', text: '#fef9c3' },
    sepia: { bg: '#fbf3d8', border: '#ca8a04', text: '#5c3409' },
  },
  {
    id: 'rosa',
    nome: 'Rosa (Exceções / Pegadinhas)',
    swatchHex: '#e11d48',
    claro: { bg: '#fff1f2', border: '#f43f5e', text: '#881337' },
    escuro: { bg: '#4c0519', border: '#fb7185', text: '#ffe4e6' },
    sepia: { bg: '#fcedee', border: '#e11d48', text: '#881337' },
  },
  {
    id: 'laranja',
    nome: 'Laranja (Jurisprudência)',
    swatchHex: '#ea580c',
    claro: { bg: '#fff7ed', border: '#f97316', text: '#7c2d12' },
    escuro: { bg: '#431407', border: '#fb923c', text: '#ffedd5' },
    sepia: { bg: '#faefe4', border: '#ea580c', text: '#7c2d12' },
  },
  {
    id: 'roxo',
    nome: 'Roxo (Doutrina / Síntese)',
    swatchHex: '#7c3aed',
    claro: { bg: '#f5f3ff', border: '#8b5cf6', text: '#4c1d95' },
    escuro: { bg: '#2e1065', border: '#a78bfa', text: '#ede9fe' },
    sepia: { bg: '#f3eefb', border: '#8b5cf6', text: '#4c1d95' },
  },
];

export const FORMAS_NO_MAPA: Array<{ id: FormaNoMapaMental; nome: string }> = [
  { id: 'retangulo', nome: 'Retângulo' },
  { id: 'arredondado', nome: 'Cápsula' },
  { id: 'cartao', nome: 'Cartão' },
  { id: 'destaque', nome: 'Destaque' },
];

export function obterEstiloCorNo(cor: CorNoMapaMental, tema: TemaLeitura) {
  const encontrada = CORES_NO_MAPA.find((c) => c.id === cor) || CORES_NO_MAPA[0];
  return encontrada[tema] || encontrada.claro;
}

export function gerarIdCurto(prefixo: string): string {
  return `${prefixo}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function estimarDimensoesNo(no: NoMapaMental): { largura: number; altura: number } {
  const larguraBase =
    typeof no.largura === 'number' && Number.isFinite(no.largura)
      ? Math.max(150, Math.min(360, no.largura))
      : no.forma === 'destaque'
      ? 230
      : 210;

  const tam = no.tamanhoTexto || 'm';
  const charsPorLinha = tam === 'g' ? 20 : tam === 'p' ? 28 : 24;
  const alturaLinhaTitulo = tam === 'g' ? 21 : tam === 'p' ? 16 : 18;
  const linhasTitulo = Math.max(1, Math.ceil((no.titulo || 'Nó').length / charsPorLinha));

  let altura = 24 + linhasTitulo * alturaLinhaTitulo;
  if (no.notas && no.notas.trim()) {
    const linhasNotas = Math.min(4, Math.max(1, Math.ceil(no.notas.trim().length / 28)));
    altura += 6 + linhasNotas * 15;
  }
  if (no.artigoRotulo) {
    altura += 20;
  }

  return {
    largura: larguraBase,
    altura: Math.max(54, altura),
  };
}

export interface GeometriaConexao {
  path: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  c1x: number;
  c1y: number;
  c2x: number;
  c2y: number;
  meioX: number;
  meioY: number;
}

export function calcularGeometriaConexao(
  origem: NoMapaMental,
  destino: NoMapaMental
): GeometriaConexao {
  const dimO = estimarDimensoesNo(origem);
  const dimD = estimarDimensoesNo(destino);

  const cx1 = origem.x + dimO.largura / 2;
  const cy1 = origem.y + dimO.altura / 2;
  const cx2 = destino.x + dimD.largura / 2;
  const cy2 = destino.y + dimD.altura / 2;

  const dx = cx2 - cx1;
  const dy = cy2 - cy1;

  let x1 = cx1;
  let y1 = cy1;
  let x2 = cx2;
  let y2 = cy2;
  let c1x = cx1;
  let c1y = cy1;
  let c2x = cx2;
  let c2y = cy2;
  let path = '';

  if (Math.abs(dx) >= Math.abs(dy)) {
    // Conexão predominantemente horizontal
    if (dx >= 0) {
      x1 = origem.x + dimO.largura;
      x2 = destino.x;
    } else {
      x1 = origem.x;
      x2 = destino.x + dimD.largura;
    }
    const curva = Math.max(42, Math.abs(x2 - x1) * 0.48);
    const dir = dx >= 0 ? 1 : -1;
    c1x = x1 + curva * dir;
    c1y = y1;
    c2x = x2 - curva * dir;
    c2y = y2;
    path = `M ${x1} ${y1} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${x2} ${y2}`;
  } else {
    // Conexão predominantemente vertical
    if (dy >= 0) {
      y1 = origem.y + dimO.altura;
      y2 = destino.y;
    } else {
      y1 = origem.y;
      y2 = destino.y + dimD.altura;
    }
    const curva = Math.max(36, Math.abs(y2 - y1) * 0.48);
    const dir = dy >= 0 ? 1 : -1;
    c1x = x1;
    c1y = y1 + curva * dir;
    c2x = x2;
    c2y = y2 - curva * dir;
    path = `M ${x1} ${y1} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${x2} ${y2}`;
  }

  return {
    path,
    x1,
    y1,
    x2,
    y2,
    c1x,
    c1y,
    c2x,
    c2y,
    meioX: (x1 + x2) / 2,
    meioY: (y1 + y2) / 2,
  };
}

function colideComNos(
  x: number,
  y: number,
  largura: number,
  altura: number,
  existentes: NoMapaMental[],
  folga = 24
): boolean {
  return existentes.some((n) => {
    const dim = estimarDimensoesNo(n);
    return !(
      x + largura + folga <= n.x ||
      n.x + dim.largura + folga <= x ||
      y + altura + folga <= n.y ||
      n.y + dim.altura + folga <= y
    );
  });
}

export function sugerirPosicaoFilho(
  nos: NoMapaMental[],
  conexoes: ConexaoMapaMental[],
  pai: NoMapaMental
): { x: number; y: number } {
  const filhosExistentes = conexoes.filter((c) => c.origemId === pai.id);
  const dimPai = estimarDimensoesNo(pai);
  const passoX = dimPai.largura + 90;
  const passoY = 96;

  // Alterna direita e esquerda quando o pai parece raiz central
  const ehRaiz = !conexoes.some((c) => c.destinoId === pai.id);
  const lado = ehRaiz && filhosExistentes.length % 2 === 1 ? -1 : 1;

  for (let tentativa = 0; tentativa < 24; tentativa++) {
    const deslocamentoIdx =
      tentativa === 0
        ? Math.floor(filhosExistentes.length / (ehRaiz ? 2 : 1))
        : tentativa;
    const sinalY = tentativa % 2 === 0 ? 1 : -1;
    const nivelY = Math.ceil(deslocamentoIdx / 2);

    const candX = Math.round(
      lado === 1 ? pai.x + passoX : pai.x - 210 - 90
    );
    const candY = Math.round(pai.y + sinalY * nivelY * passoY);

    if (!colideComNos(candX, candY, 210, 64, nos)) {
      return { x: candX, y: candY };
    }
  }

  return {
    x: pai.x + (lado === 1 ? passoX : -300),
    y: pai.y + filhosExistentes.length * passoY,
  };
}

export function organizarLayoutMapaMental(
  nos: NoMapaMental[],
  conexoes: ConexaoMapaMental[]
): NoMapaMental[] {
  if (nos.length === 0) return [];
  if (nos.length === 1) {
    return [{ ...nos[0], x: 420, y: 280 }];
  }

  const mapaNos = new Map(nos.map((n) => [n.id, n]));
  const grauEntrada = new Map<string, number>();
  const filhosPorNo = new Map<string, string[]>();

  for (const n of nos) {
    grauEntrada.set(n.id, 0);
    filhosPorNo.set(n.id, []);
  }
  for (const c of conexoes) {
    if (!mapaNos.has(c.origemId) || !mapaNos.has(c.destinoId)) continue;
    if (c.origemId === c.destinoId) continue;
    grauEntrada.set(c.destinoId, (grauEntrada.get(c.destinoId) || 0) + 1);
    filhosPorNo.get(c.origemId)!.push(c.destinoId);
  }

  const raizes = nos
    .filter((n) => (grauEntrada.get(n.id) || 0) === 0)
    .map((n) => n.id);
  if (raizes.length === 0) {
    raizes.push(nos[0].id);
  }

  const visitados = new Set<string>();
  const arvoreFilhos = new Map<string, string[]>();

  const construirArvore = (id: string) => {
    visitados.add(id);
    const diretos = filhosPorNo.get(id) || [];
    const aceitos: string[] = [];
    for (const fId of diretos) {
      if (!visitados.has(fId)) {
        aceitos.push(fId);
        construirArvore(fId);
      }
    }
    arvoreFilhos.set(id, aceitos);
  };

  for (const rId of raizes) {
    if (!visitados.has(rId)) {
      construirArvore(rId);
    }
  }
  // Nós desconexos ou em ciclos restantes viram raízes extras
  for (const n of nos) {
    if (!visitados.has(n.id)) {
      raizes.push(n.id);
      construirArvore(n.id);
    }
  }

  const calcularPesoSubarvore = (id: string): number => {
    const filhos = arvoreFilhos.get(id) || [];
    if (filhos.length === 0) {
      return estimarDimensoesNo(mapaNos.get(id)!).altura + 28;
    }
    const somaFilhos = filhos.reduce((acc, f) => acc + calcularPesoSubarvore(f), 0);
    const proprio = estimarDimensoesNo(mapaNos.get(id)!).altura + 28;
    return Math.max(proprio, somaFilhos);
  };

  const posicoes = new Map<string, { x: number; y: number }>();
  const espacoHorizontal = 290;

  const posicionarSubarvore = (
    id: string,
    xAtual: number,
    yCentro: number,
    direcao: 1 | -1
  ) => {
    const no = mapaNos.get(id)!;
    const dim = estimarDimensoesNo(no);
    posicoes.set(id, {
      x: Math.round(xAtual),
      y: Math.round(yCentro - dim.altura / 2),
    });

    const filhos = arvoreFilhos.get(id) || [];
    if (filhos.length === 0) return;

    const pesos = filhos.map((f) => calcularPesoSubarvore(f));
    const totalAltura = pesos.reduce((a, b) => a + b, 0);
    let cursorY = yCentro - totalAltura / 2;

    filhos.forEach((fId, idx) => {
      const peso = pesos[idx];
      const centroFilhoY = cursorY + peso / 2;
      const proxX =
        direcao === 1
          ? xAtual + espacoHorizontal
          : xAtual - espacoHorizontal;
      posicionarSubarvore(fId, proxX, centroFilhoY, direcao);
      cursorY += peso;
    });
  };

  // Primeira raiz: layout bilateral clássico de mapa mental (ramos divididos entre direita e esquerda)
  const raizPrincipal = raizes[0];
  const filhosRaiz = arvoreFilhos.get(raizPrincipal) || [];
  const noRaiz = mapaNos.get(raizPrincipal)!;
  const dimRaiz = estimarDimensoesNo(noRaiz);

  if (raizes.length === 1 && filhosRaiz.length >= 2) {
    const direitaIds: string[] = [];
    const esquerdaIds: string[] = [];
    filhosRaiz.forEach((fId, idx) => {
      if (idx % 2 === 0) direitaIds.push(fId);
      else esquerdaIds.push(fId);
    });

    const alturaDir = direitaIds.reduce((acc, f) => acc + calcularPesoSubarvore(f), 0);
    const alturaEsq = esquerdaIds.reduce((acc, f) => acc + calcularPesoSubarvore(f), 0);
    const centroY = Math.max(280, Math.max(alturaDir, alturaEsq) / 2 + 80);
    const centroX = esquerdaIds.length > 0 ? 520 : 200;

    posicoes.set(raizPrincipal, {
      x: centroX,
      y: Math.round(centroY - dimRaiz.altura / 2),
    });

    let yDir = centroY - alturaDir / 2;
    for (const fId of direitaIds) {
      const p = calcularPesoSubarvore(fId);
      posicionarSubarvore(fId, centroX + espacoHorizontal, yDir + p / 2, 1);
      yDir += p;
    }

    let yEsq = centroY - alturaEsq / 2;
    for (const fId of esquerdaIds) {
      const p = calcularPesoSubarvore(fId);
      posicionarSubarvore(fId, centroX - espacoHorizontal, yEsq + p / 2, -1);
      yEsq += p;
    }
  } else {
    let cursorRaizY = 120;
    for (const rId of raizes) {
      const pesoRaiz = calcularPesoSubarvore(rId);
      posicionarSubarvore(rId, 140, cursorRaizY + pesoRaiz / 2, 1);
      cursorRaizY += pesoRaiz + 50;
    }
  }

  return nos.map((n) => {
    const p = posicoes.get(n.id);
    return p ? { ...n, x: p.x, y: p.y } : n;
  });
}

export function criarMapaMentalModelo(
  tipo: 'em_branco' | 'estrutura_artigo',
  tituloPersonalizado?: string,
  codigoId?: string
): MapaMental {
  const agora = Date.now();
  const idCentral = gerarIdCurto('no');

  if (tipo === 'em_branco') {
    return {
      id: gerarIdCurto('mapa'),
      titulo: tituloPersonalizado?.trim() || 'Novo Mapa Mental',
      codigoId,
      nos: [
        {
          id: idCentral,
          titulo: tituloPersonalizado?.trim() || 'Tema Central',
          notas: 'Dê duplo clique para editar ou adicione novos ramos.',
          x: 420,
          y: 260,
          largura: 230,
          cor: 'azul',
          forma: 'destaque',
          tamanhoTexto: 'g',
        },
      ],
      conexoes: [],
      viewport: { x: 0, y: 0, zoom: 1 },
      criadoEm: agora,
      atualizadoEm: agora,
    };
  }

  const ramos: Array<{ titulo: string; notas: string; cor: CorNoMapaMental }> = [
    {
      titulo: 'Regra Geral',
      notas: 'Previsão principal do dispositivo legal.',
      cor: 'azul',
    },
    {
      titulo: 'Requisitos',
      notas: 'Condições cumulativas ou alternativas exigidas pela lei.',
      cor: 'verde',
    },
    {
      titulo: 'Exceções e Ressalvas',
      notas: 'Hipóteses em que a regra não se aplica (atenção em provas).',
      cor: 'rosa',
    },
    {
      titulo: 'Prazos e Competência',
      notas: 'Contagem de prazos, quórum e órgão competente.',
      cor: 'amarelo',
    },
    {
      titulo: 'Jurisprudência e Súmulas',
      notas: 'Entendimentos do STF e STJ sobre o tema.',
      cor: 'laranja',
    },
  ];

  const nosBrutos: NoMapaMental[] = [
    {
      id: idCentral,
      titulo: tituloPersonalizado?.trim() || 'Instituto Jurídico',
      notas: 'Conceito central e fundamento normativo.',
      x: 500,
      y: 280,
      largura: 240,
      cor: 'roxo',
      forma: 'destaque',
      tamanhoTexto: 'g',
    },
  ];

  const conexoes: ConexaoMapaMental[] = [];
  for (const ramo of ramos) {
    const noId = gerarIdCurto('no');
    nosBrutos.push({
      id: noId,
      titulo: ramo.titulo,
      notas: ramo.notas,
      x: 0,
      y: 0,
      largura: 215,
      cor: ramo.cor,
      forma: 'cartao',
      tamanhoTexto: 'm',
    });
    conexoes.push({
      id: gerarIdCurto('con'),
      origemId: idCentral,
      destinoId: noId,
      estilo: 'solida',
    });
  }

  return {
    id: gerarIdCurto('mapa'),
    titulo: tituloPersonalizado?.trim() || 'Estrutura de Estudo Jurídico',
    descricao: 'Modelo esquematizado com regra geral, requisitos, exceções, prazos e jurisprudência.',
    codigoId,
    nos: organizarLayoutMapaMental(nosBrutos, conexoes),
    conexoes,
    viewport: { x: 0, y: 0, zoom: 1 },
    criadoEm: agora,
    atualizadoEm: agora,
  };
}

function mapearCorGrifoParaCorNo(corId?: string): CorNoMapaMental {
  switch (corId) {
    case 'verde':
      return 'verde';
    case 'azul':
      return 'azul';
    case 'rosa':
      return 'rosa';
    case 'laranja':
      return 'laranja';
    case 'amarelo':
      return 'amarelo';
    default:
      return 'neutro';
  }
}

export function gerarMapaDeCodigo(
  codigo: Codigo,
  artigos: Artigo[],
  grifos: Grifo[],
  anotacoes: Anotacao[],
  limiteArtigos = 14
): MapaMental {
  const agora = Date.now();
  const idCentral = gerarIdCurto('no');

  const grifosPorArtigo = new Map<string, Grifo[]>();
  for (const g of grifos) {
    const arr = grifosPorArtigo.get(g.artigoId) || [];
    arr.push(g);
    grifosPorArtigo.set(g.artigoId, arr);
  }

  const anotacoesPorArtigo = new Map<string, Anotacao[]>();
  for (const n of anotacoes) {
    const arr = anotacoesPorArtigo.get(n.artigoId) || [];
    arr.push(n);
    anotacoesPorArtigo.set(n.artigoId, arr);
  }

  const ordenados = [...artigos].sort((a, b) => a.ordem - b.ordem);
  const marcados = ordenados.filter(
    (a) =>
      (grifosPorArtigo.get(a.id)?.length || 0) > 0 ||
      (anotacoesPorArtigo.get(a.id)?.length || 0) > 0
  );

  const selecionados = (marcados.length > 0 ? marcados : ordenados).slice(0, limiteArtigos);

  const nos: NoMapaMental[] = [
    {
      id: idCentral,
      titulo: `${codigo.sigla} — ${codigo.nome}`,
      notas:
        marcados.length > 0
          ? `Mapa gerado a partir de ${selecionados.length} dispositivo(s) com marcações ou anotações.`
          : `Mapa inicial dos primeiros ${selecionados.length} dispositivo(s) de ${codigo.sigla}.`,
      x: 500,
      y: 280,
      largura: 250,
      cor: 'azul',
      forma: 'destaque',
      tamanhoTexto: 'g',
    },
  ];
  const conexoes: ConexaoMapaMental[] = [];

  for (const art of selecionados) {
    const gs = grifosPorArtigo.get(art.id) || [];
    const ns = anotacoesPorArtigo.get(art.id) || [];
    const rotuloArt = `${codigo.sigla} · ${formatarRotuloUnidade(art, { curto: true })}`;
    const resumoGrifos = gs
      .slice(0, 2)
      .map((g) => g.trecho.trim())
      .filter(Boolean)
      .join(' · ');
    const resumoBase =
      resumoGrifos ||
      art.epigrafe ||
      art.blocos[0]?.texto.slice(0, 140) ||
      'Dispositivo legal';

    const corNo = gs[0] ? mapearCorGrifoParaCorNo(gs[0].corId) : 'neutro';
    const artNoId = gerarIdCurto('no');
    nos.push({
      id: artNoId,
      titulo: formatarRotuloUnidade(art, { curto: true }) + (art.epigrafe ? ` — ${art.epigrafe}` : ''),
      notas: resumoBase.length > 160 ? `${resumoBase.slice(0, 157)}…` : resumoBase,
      x: 0,
      y: 0,
      largura: 225,
      cor: corNo,
      forma: 'cartao',
      tamanhoTexto: 'm',
      artigoId: art.id,
      codigoId: codigo.id,
      artigoRotulo: rotuloArt,
    });
    conexoes.push({
      id: gerarIdCurto('con'),
      origemId: idCentral,
      destinoId: artNoId,
      estilo: 'solida',
    });

    for (const nota of ns.slice(0, 2)) {
      const textoNota = (nota.conteudoTexto || '').trim();
      if (!textoNota) continue;
      const notaNoId = gerarIdCurto('no');
      nos.push({
        id: notaNoId,
        titulo: nota.trechoSelecionado ? `Nota: "${nota.trechoSelecionado.slice(0, 40)}"` : 'Anotação de estudo',
        notas: textoNota.length > 180 ? `${textoNota.slice(0, 177)}…` : textoNota,
        x: 0,
        y: 0,
        largura: 210,
        cor: mapearCorGrifoParaCorNo(nota.corId) || 'amarelo',
        forma: 'retangulo',
        tamanhoTexto: 'p',
        artigoId: art.id,
        codigoId: codigo.id,
        artigoRotulo: rotuloArt,
      });
      conexoes.push({
        id: gerarIdCurto('con'),
        origemId: artNoId,
        destinoId: notaNoId,
        rotulo: 'nota',
        estilo: 'tracejada',
      });
    }
  }

  return {
    id: gerarIdCurto('mapa'),
    titulo: `Mapa · ${codigo.sigla}`,
    descricao: `Esquema visual de ${codigo.nome}`,
    codigoId: codigo.id,
    nos: organizarLayoutMapaMental(nos, conexoes),
    conexoes,
    viewport: { x: 0, y: 0, zoom: 1 },
    criadoEm: agora,
    atualizadoEm: agora,
  };
}

function quebrarLinhasCanvas(
  ctx: CanvasRenderingContext2D,
  texto: string,
  larguraMax: number,
  maxLinhas = 6
): string[] {
  const paragrafos = texto.replace(/\r\n?/g, '\n').split('\n');
  const linhas: string[] = [];

  for (const paragrafo of paragrafos) {
    if (!paragrafo.trim()) {
      linhas.push('');
      continue;
    }
    const palavras = paragrafo.split(/\s+/);
    let atual = '';
    for (const p of palavras) {
      const candidata = atual ? `${atual} ${p}` : p;
      if (ctx.measureText(candidata).width > larguraMax && atual) {
        linhas.push(atual);
        atual = p;
      } else {
        atual = candidata;
      }
      if (linhas.length >= maxLinhas) break;
    }
    if (atual && linhas.length < maxLinhas) {
      linhas.push(atual);
    }
    if (linhas.length >= maxLinhas) break;
  }

  return linhas.slice(0, maxLinhas);
}

function desenharRetanguloArredondado(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const raio = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + raio, y);
  ctx.arcTo(x + w, y, x + w, y + h, raio);
  ctx.arcTo(x + w, y + h, x, y + h, raio);
  ctx.arcTo(x, y + h, x, y, raio);
  ctx.arcTo(x, y, x + w, y, raio);
  ctx.closePath();
}

export interface EnquadramentoMapaPdf {
  x: number;
  y: number;
  largura: number;
  altura: number;
  escala: number;
}

export function calcularEnquadramentoMapaPdf(
  larguraConteudo: number,
  alturaConteudo: number,
  areaX: number,
  areaY: number,
  areaLargura: number,
  areaAltura: number
): EnquadramentoMapaPdf {
  const wSeg = Math.max(1, larguraConteudo);
  const hSeg = Math.max(1, alturaConteudo);
  const escala = Math.min(1.08, areaLargura / wSeg, areaAltura / hSeg);
  const largura = wSeg * escala;
  const altura = hSeg * escala;
  return {
    x: areaX + (areaLargura - largura) / 2,
    y: areaY + (areaAltura - altura) / 2,
    largura,
    altura,
    escala,
  };
}

function calcularLimitesMapaMental(mapa: MapaMental): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
} {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const no of mapa.nos) {
    const dim = estimarDimensoesNo(no);
    minX = Math.min(minX, no.x);
    minY = Math.min(minY, no.y);
    maxX = Math.max(maxX, no.x + dim.largura);
    maxY = Math.max(maxY, no.y + dim.altura);
  }

  const mapaNos = new Map(mapa.nos.map((n) => [n.id, n]));
  for (const con of mapa.conexoes) {
    const o = mapaNos.get(con.origemId);
    const d = mapaNos.get(con.destinoId);
    if (!o || !d) continue;
    const geom = calcularGeometriaConexao(o, d);
    minX = Math.min(minX, geom.x1, geom.x2, geom.meioX - 40);
    maxX = Math.max(maxX, geom.x1, geom.x2, geom.meioX + 40);
    minY = Math.min(minY, geom.y1, geom.y2, geom.meioY - 16);
    maxY = Math.max(maxY, geom.y1, geom.y2, geom.meioY + 16);
  }

  if (!Number.isFinite(minX) || !Number.isFinite(minY)) {
    return { minX: 0, minY: 0, maxX: 400, maxY: 200 };
  }
  return { minX, minY, maxX, maxY };
}

function desenharSetaConexaoCanvas(
  ctx: CanvasRenderingContext2D,
  x2: number,
  y2: number,
  c2x: number,
  c2y: number,
  cor: string
) {
  const dx = x2 - c2x;
  const dy = y2 - c2y;
  if (Math.hypot(dx, dy) < 0.01) return;
  const angulo = Math.atan2(dy, dx);
  const tamanho = 8;
  ctx.save();
  ctx.translate(x2, y2);
  ctx.rotate(angulo);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(-tamanho, -tamanho * 0.52);
  ctx.lineTo(-tamanho, tamanho * 0.52);
  ctx.closePath();
  ctx.fillStyle = cor;
  ctx.fill();
  ctx.restore();
}

function renderizarMapaMentalEmCanvas(
  mapa: MapaMental,
  opcoes: {
    tema: TemaLeitura;
    fundoBrancoPuro?: boolean;
    incluirCabecalhoCanvas?: boolean;
    padding?: number;
    escala?: number;
  }
): { canvas: HTMLCanvasElement; larguraLogica: number; alturaLogica: number } | null {
  if (mapa.nos.length === 0) return null;

  const { minX, minY, maxX, maxY } = calcularLimitesMapaMental(mapa);
  const fundoBrancoPuro = !!opcoes.fundoBrancoPuro;
  const incluirCabecalhoCanvas = !!opcoes.incluirCabecalhoCanvas;
  const temaEfetivo: TemaLeitura = fundoBrancoPuro ? 'claro' : opcoes.tema;
  const padding = opcoes.padding ?? (fundoBrancoPuro ? 24 : 64);
  const cabecalhoAltura = incluirCabecalhoCanvas ? 56 : 0;
  const rodapeAltura = incluirCabecalhoCanvas ? 30 : 0;

  const larguraConteudo = Math.ceil(maxX - minX + padding * 2);
  const alturaConteudo = Math.ceil(maxY - minY + padding * 2 + cabecalhoAltura + rodapeAltura);
  const largura = incluirCabecalhoCanvas ? Math.max(720, larguraConteudo) : Math.max(180, larguraConteudo);
  const altura = incluirCabecalhoCanvas ? Math.max(460, alturaConteudo) : Math.max(100, alturaConteudo);

  const escala =
    opcoes.escala ??
    (fundoBrancoPuro
      ? Math.min(4, Math.max(2.5, 2600 / Math.max(largura, altura, 1)))
      : 2);

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(largura * escala);
  canvas.height = Math.round(altura * escala);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.scale(escala, escala);

  const bgCanvas = fundoBrancoPuro
    ? '#ffffff'
    : temaEfetivo === 'escuro'
    ? '#0b1120'
    : temaEfetivo === 'sepia'
    ? '#f4efe6'
    : '#f8fafc';
  const textPrimary =
    temaEfetivo === 'escuro' ? '#f1f5f9' : temaEfetivo === 'sepia' ? '#2d2418' : '#0f172a';
  const textMuted =
    temaEfetivo === 'escuro' ? '#94a3b8' : temaEfetivo === 'sepia' ? '#7c6b53' : '#64748b';
  const corLinha =
    fundoBrancoPuro
      ? '#64748b'
      : temaEfetivo === 'escuro'
      ? '#64748b'
      : temaEfetivo === 'sepia'
      ? '#a8967a'
      : '#94a3b8';

  ctx.fillStyle = bgCanvas;
  ctx.fillRect(0, 0, largura, altura);

  const desenharLogoInstagramCanvas = (
    x: number,
    yTop: number,
    tamanho: number,
    cor: string
  ) => {
    ctx.save();
    ctx.strokeStyle = cor;
    ctx.fillStyle = cor;
    ctx.lineWidth = Math.max(1, tamanho * 0.11);
    desenharRetanguloArredondado(ctx, x, yTop, tamanho, tamanho, tamanho * 0.28);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(x + tamanho / 2, yTop + tamanho / 2, tamanho * 0.23, 0, Math.PI * 2);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(x + tamanho * 0.74, yTop + tamanho * 0.26, tamanho * 0.07, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  if (incluirCabecalhoCanvas) {
    ctx.fillStyle = textPrimary;
    ctx.font = 'bold 16px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(mapa.titulo, 32, 32);

    ctx.save();
    ctx.globalAlpha = 0.55;
    ctx.fillStyle = textMuted;
    ctx.font = '11px "Plus Jakarta Sans", sans-serif';
    const prefixoHeader = `Lei Seca · ${SITE_LABEL}  ·  `;
    ctx.fillText(prefixoHeader, 32, 48);
    const xIconeHeader = 32 + ctx.measureText(prefixoHeader).width;
    desenharLogoInstagramCanvas(xIconeHeader, 39.5, 9.5, textMuted);
    ctx.fillText(INSTAGRAM_HANDLE, xIconeHeader + 13, 48);
    ctx.restore();
  }

  // Centraliza caso largura/altura tenha atingido o piso mínimo
  const extraX = Math.max(0, (largura - larguraConteudo) / 2);
  const extraY = Math.max(0, (altura - alturaConteudo) / 2);
  const offsetX = padding + extraX - minX;
  const offsetY = padding + cabecalhoAltura + extraY - minY;
  const mapaNos = new Map(mapa.nos.map((n) => [n.id, n]));

  // Desenha conexões
  ctx.save();
  ctx.translate(offsetX, offsetY);
  for (const con of mapa.conexoes) {
    const o = mapaNos.get(con.origemId);
    const d = mapaNos.get(con.destinoId);
    if (!o || !d) continue;
    const geom = calcularGeometriaConexao(o, d);

    ctx.save();
    ctx.strokeStyle = corLinha;
    ctx.lineWidth = 2;
    if (con.estilo === 'tracejada') {
      ctx.setLineDash([6, 5]);
    }
    ctx.beginPath();
    ctx.moveTo(geom.x1, geom.y1);
    ctx.bezierCurveTo(geom.c1x, geom.c1y, geom.c2x, geom.c2y, geom.x2, geom.y2);
    ctx.stroke();
    ctx.restore();

    desenharSetaConexaoCanvas(ctx, geom.x2, geom.y2, geom.c2x, geom.c2y, corLinha);

    if (con.rotulo?.trim()) {
      ctx.font = '500 11px "Plus Jakarta Sans", sans-serif';
      const textoRotulo = con.rotulo.trim();
      const wLabel = ctx.measureText(textoRotulo).width + 14;
      desenharRetanguloArredondado(ctx, geom.meioX - wLabel / 2, geom.meioY - 10, wLabel, 20, 6);
      ctx.fillStyle = bgCanvas;
      ctx.fill();
      if (fundoBrancoPuro) {
        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      ctx.fillStyle = fundoBrancoPuro ? '#334155' : textMuted;
      ctx.textAlign = 'center';
      ctx.fillText(textoRotulo, geom.meioX, geom.meioY + 4);
      ctx.textAlign = 'left';
    }
  }

  // Desenha nós
  for (const no of mapa.nos) {
    const dim = estimarDimensoesNo(no);
    const est = obterEstiloCorNo(no.cor, temaEfetivo);
    const raio =
      no.forma === 'arredondado'
        ? Math.min(26, dim.altura / 2)
        : no.forma === 'destaque'
        ? 14
        : 10;

    desenharRetanguloArredondado(ctx, no.x, no.y, dim.largura, dim.altura, raio);
    ctx.fillStyle = est.bg;
    ctx.fill();
    ctx.lineWidth = no.forma === 'destaque' ? 2.5 : 1.5;
    ctx.strokeStyle =
      fundoBrancoPuro && no.cor === 'neutro' ? '#94a3b8' : est.border;
    ctx.stroke();

    const fontTituloSize = no.tamanhoTexto === 'g' ? 14 : no.tamanhoTexto === 'p' ? 12 : 13;
    ctx.fillStyle = est.text;
    ctx.font = `600 ${fontTituloSize}px "Plus Jakarta Sans", sans-serif`;
    const linhasT = quebrarLinhasCanvas(ctx, no.titulo || 'Nó', dim.largura - 24, 3);
    let cursorY = no.y + 22;
    for (const ln of linhasT) {
      ctx.fillText(ln, no.x + 12, cursorY);
      cursorY += fontTituloSize + 4;
    }

    if (no.notas?.trim()) {
      ctx.fillStyle = textMuted;
      ctx.font = '11px "Plus Jakarta Sans", sans-serif';
      const linhasN = quebrarLinhasCanvas(ctx, no.notas.trim(), dim.largura - 24, 3);
      for (const ln of linhasN) {
        ctx.fillText(ln, no.x + 12, cursorY);
        cursorY += 14;
      }
    }

    if (no.artigoRotulo) {
      ctx.fillStyle = est.border;
      ctx.font = '600 10px "JetBrains Mono", monospace';
      ctx.fillText(no.artigoRotulo, no.x + 12, no.y + dim.altura - 10);
    }
  }
  ctx.restore();

  if (incluirCabecalhoCanvas) {
    ctx.save();
    ctx.globalAlpha = 0.72;
    ctx.fillStyle = textMuted;
    ctx.font = '11px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'left';
    const prefixoFooter = `${SITE_LABEL}  ·  `;
    ctx.fillText(prefixoFooter, 32, altura - 14);
    const xIconeFooter = 32 + ctx.measureText(prefixoFooter).width;
    desenharLogoInstagramCanvas(xIconeFooter, altura - 22.5, 9.5, textMuted);
    ctx.fillText(INSTAGRAM_HANDLE, xIconeFooter + 13, altura - 14);
    ctx.textAlign = 'right';
    ctx.fillText('Página 1 de 1', largura - 32, altura - 14);
    ctx.restore();
  }

  return { canvas, larguraLogica: largura, alturaLogica: altura };
}

function acionarDownloadBlob(blob: Blob, nomeArquivo: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = sanitizarNomeArquivo(nomeArquivo);
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function gerarNomeArquivoMapaMental(
  titulo: string | null | undefined,
  formato: 'png' | 'pdf'
): string {
  return formatarNomeArquivoLeiSeca(titulo, formato, 'Mapa Mental');
}

export async function exportarMapaMentalComoPng(
  mapa: MapaMental,
  tema: TemaLeitura = 'claro'
): Promise<void> {
  const render = renderizarMapaMentalEmCanvas(mapa, {
    tema,
    fundoBrancoPuro: false,
    incluirCabecalhoCanvas: true,
    padding: 64,
    escala: 2,
  });
  if (!render) return;

  const blob = await new Promise<Blob | null>((resolve) =>
    render.canvas.toBlob((b) => resolve(b), 'image/png')
  );
  if (!blob) return;
  acionarDownloadBlob(blob, gerarNomeArquivoMapaMental(mapa.titulo, 'png'));
}

export function gerarPdfMapaMental(
  mapa: MapaMental,
  cabecalhoImagem?: ImagemCabecalhoPdf | null
): Blob {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  const larguraPagina = doc.internal.pageSize.getWidth();
  const alturaPagina = doc.internal.pageSize.getHeight();

  // Fundo branco explícito em toda a página paisagem
  doc.setFillColor(255, 255, 255);
  doc.rect(0, 0, larguraPagina, alturaPagina, 'F');

  const aplicarOpacidadePdf = (opacidade: number) => {
    const docComEstado = doc as unknown as { setGState?: (estado: unknown) => void };
    if (typeof docComEstado.setGState === 'function' && typeof GState === 'function') {
      docComEstado.setGState(new GState({ opacity: opacidade }));
    }
  };

  const margemX = 34;
  const margemInferior = 38;
  const larguraTotal = larguraPagina - margemX * 2;
  let y = 22;

  const tamanhoIconeInsta = 7.2;
  const gapIconeInsta = 3;
  const desenharHandleInstagramPdf = (
    xInicio: number,
    yBaseline: number,
    fontSize: number,
    corRgb: [number, number, number]
  ) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(fontSize);
    const larguraHandle = doc.getTextWidth(INSTAGRAM_HANDLE);
    const yIcone = yBaseline - tamanhoIconeInsta + 1.1;
    desenharLogoInstagramPdf(doc, xInicio, yIcone, tamanhoIconeInsta, corRgb);
    doc.setTextColor(corRgb[0], corRgb[1], corRgb[2]);
    doc.text(INSTAGRAM_HANDLE, xInicio + tamanhoIconeInsta + gapIconeInsta, yBaseline);
    const larguraTotalBloco = tamanhoIconeInsta + gapIconeInsta + larguraHandle;
    if (typeof doc.link === 'function') {
      doc.link(xInicio, yBaseline - 8, larguraTotalBloco, 11, {
        url: INSTAGRAM_URL,
      });
    }
  };

  const desenharIdentificacaoCabecalhoDireita = (yBaseline: number) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    doc.text(SITE_LABEL, margemX + larguraTotal, yBaseline, { align: 'right' });
    if (typeof doc.link === 'function') {
      const larguraLink = doc.getTextWidth(SITE_LABEL);
      doc.link(margemX + larguraTotal - larguraLink, yBaseline - 8, larguraLink, 11, {
        url: SITE_URL,
      });
    }

    const yInsta = yBaseline + 10.5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    const larguraBlocoInsta =
      tamanhoIconeInsta + gapIconeInsta + doc.getTextWidth(INSTAGRAM_HANDLE);
    desenharHandleInstagramPdf(
      margemX + larguraTotal - larguraBlocoInsta,
      yInsta,
      7.5,
      [100, 116, 139]
    );
  };

  // Cabeçalho discreto (opacidade reduzida): logo à esquerda, site + Instagram à direita
  aplicarOpacidadePdf(0.45);
  if (cabecalhoImagem?.dataUrl && cabecalhoImagem.larguraPx > 0 && cabecalhoImagem.alturaPx > 0) {
    const proporcao = cabecalhoImagem.larguraPx / cabecalhoImagem.alturaPx;
    let larguraImg = Math.min(larguraTotal * 0.34, 175);
    let alturaImg = larguraImg / proporcao;
    if (alturaImg > 28) {
      alturaImg = 28;
      larguraImg = alturaImg * proporcao;
    }
    doc.addImage(cabecalhoImagem.dataUrl, 'PNG', margemX, y, larguraImg, alturaImg);
    desenharIdentificacaoCabecalhoDireita(y + alturaImg / 2 - 1);
    aplicarOpacidadePdf(1);
    // Espaço de pelo menos duas linhas (~30pt) entre o cabeçalho e o restante do conteúdo
    y += Math.max(alturaImg, 22) + 30;
  } else {
    y = 36;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(71, 85, 105);
    doc.text('LEI SECA · MAPA MENTAL', margemX, y);
    desenharIdentificacaoCabecalhoDireita(y - 2);
    aplicarOpacidadePdf(1);
    y += 30;
  }

  // Título e resumo centralizados acima da área útil do mapa
  const tituloTexto = (mapa.titulo || 'Mapa Mental').trim();
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(15, 23, 42);
  const linhasTitulo = doc.splitTextToSize(tituloTexto, larguraTotal * 0.86);
  const linhasExibidas = linhasTitulo.slice(0, 2);
  for (const ln of linhasExibidas) {
    doc.text(ln, larguraPagina / 2, y, { align: 'center' });
    y += 18;
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  doc.text(
    `${mapa.nos.length} ${mapa.nos.length === 1 ? 'nó' : 'nós'} · ${mapa.conexoes.length} ${
      mapa.conexoes.length === 1 ? 'ligação' : 'ligações'
    } · Exportado em ${formatarDataBR(Date.now())}`,
    larguraPagina / 2,
    y,
    { align: 'center' }
  );
  y += 10;

  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.75);
  doc.line(margemX, y, margemX + larguraTotal, y);

  const areaX = margemX;
  const areaY = y + 12;
  const areaLargura = larguraTotal;
  const areaAltura = Math.max(120, alturaPagina - margemInferior - areaY);

  const render =
    typeof document !== 'undefined'
      ? renderizarMapaMentalEmCanvas(mapa, {
          tema: 'claro',
          fundoBrancoPuro: true,
          incluirCabecalhoCanvas: false,
          padding: 24,
        })
      : null;

  if (render) {
    const enquadramento = calcularEnquadramentoMapaPdf(
      render.larguraLogica,
      render.alturaLogica,
      areaX,
      areaY,
      areaLargura,
      areaAltura
    );
    const dataUrl = render.canvas.toDataURL('image/png');
    doc.addImage(
      dataUrl,
      'PNG',
      enquadramento.x,
      enquadramento.y,
      enquadramento.largura,
      enquadramento.altura,
      undefined,
      'FAST'
    );
  } else {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(11);
    doc.setTextColor(100, 116, 139);
    doc.text('Mapa mental sem nós para exibição.', larguraPagina / 2, areaY + areaAltura / 2, {
      align: 'center',
    });
  }

  // Rodapé inferior: site + logo do Instagram/@handle à esquerda e contagem de páginas à direita
  const yLinhaRodape = alturaPagina - 26;
  const yTextoRodape = alturaPagina - 14;
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.5);
  doc.line(margemX, yLinhaRodape, margemX + larguraTotal, yLinhaRodape);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text(SITE_LABEL, margemX, yTextoRodape);
  const wSiteF = doc.getTextWidth(SITE_LABEL);
  if (typeof doc.link === 'function') {
    doc.link(margemX, yTextoRodape - 8, wSiteF, 11, { url: SITE_URL });
  }

  const separadorF = '  ·  ';
  const wSepF = doc.getTextWidth(separadorF);
  doc.setTextColor(148, 163, 184);
  doc.text(separadorF, margemX + wSiteF, yTextoRodape);

  const xInstaF = margemX + wSiteF + wSepF;
  desenharHandleInstagramPdf(xInstaF, yTextoRodape, 8, [71, 85, 105]);

  doc.setTextColor(100, 116, 139);
  doc.text('Página 1 de 1', margemX + larguraTotal, yTextoRodape, { align: 'right' });

  return doc.output('blob');
}

export async function exportarMapaMentalComoPdf(mapa: MapaMental): Promise<void> {
  if (mapa.nos.length === 0) return;
  const cabecalhoImagem = await carregarImagemCabecalhoPdf();
  const blob = gerarPdfMapaMental(mapa, cabecalhoImagem);
  acionarDownloadBlob(blob, gerarNomeArquivoMapaMental(mapa.titulo, 'pdf'));
}
