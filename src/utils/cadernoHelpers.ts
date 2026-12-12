import type {
  CadernoExportMeta,
  DadosExportacaoPreparados,
  OpcoesExportacao,
} from '@/src/export/exporters';
import type {
  Anotacao,
  Artigo,
  Codigo,
  Colecao,
  CorConfig,
  Grifo,
  NotaCaderno,
} from '@/src/types/domain';
import { normalizarCorHex6 } from '@/src/utils/studyHelpers';

export const COR_CADERNO_PADRAO = '#1e3a8a';

export const CORES_CADERNO_PADRAO = [
  { id: 'azul_marinho', nome: 'Azul Marinho', hex: '#1e3a8a' },
  { id: 'esmeralda', nome: 'Esmeralda', hex: '#0f766e' },
  { id: 'ambar', nome: 'Âmbar', hex: '#b45309' },
  { id: 'vinho', nome: 'Vinho', hex: '#9f1239' },
  { id: 'violeta', nome: 'Violeta', hex: '#6d28d9' },
  { id: 'azul_ceruleo', nome: 'Azul Cobalto', hex: '#0369a1' },
  { id: 'verde_floresta', nome: 'Verde Folha', hex: '#15803d' },
  { id: 'grafite', nome: 'Grafite', hex: '#334155' },
] as const;

export function obterCorCadernoSegura(cor?: string): string {
  return normalizarCorHex6(cor || COR_CADERNO_PADRAO, COR_CADERNO_PADRAO);
}

export interface FontesCaderno {
  codigos: Codigo[];
  artigos: Artigo[];
  grifos: Grifo[];
  anotacoes: Anotacao[];
}

export interface ArtigoResolvidoCaderno {
  artigo: Artigo;
  codigo?: Codigo;
  explicitoNoCaderno: boolean;
}

export interface EstatisticasCaderno {
  totalArtigos: number;
  totalGrifos: number;
  totalAnotacoesArtigo: number;
  totalNotasLivres: number;
  totalCodigos: number;
}

export interface ConteudoCadernoResolvido {
  caderno: Colecao;
  incluirTodasMarcacoesDosArtigos: boolean;
  artigosOrdenados: ArtigoResolvidoCaderno[];
  grifosPorArtigo: Map<string, Grifo[]>;
  anotacoesPorArtigo: Map<string, Anotacao[]>;
  notasLivres: NotaCaderno[];
  codigosEnvolvidos: Codigo[];
  siglasPorCodigoId: Record<string, string>;
  nomesPorCodigoId: Record<string, string>;
  estatisticas: EstatisticasCaderno;
}

/**
 * Resolve o conteúdo isolado de um caderno específico.
 *
 * Algoritmo de isolamento disciplinar:
 * - Quando `incluirTodasMarcacoesDosArtigos !== false` (padrão), artigos adicionados ao caderno
 *   trazem consigo todos os seus grifos e anotações, além de eventuais grifos/anotações avulsos
 *   fixados explicitamente no caderno.
 * - Quando `incluirTodasMarcacoesDosArtigos === false` (modo isolado), apenas os grifos e
 *   anotações explicitamente vinculados ao caderno (`grifoIds` / `anotacaoIds`) são incluídos,
 *   permitindo separar marcações de disciplinas distintas que recaiam sobre o mesmo artigo
 *   (ex.: Art. 5º da CF no caderno de Direito Penal vs. no caderno de Direito Tributário).
 */
export function resolverConteudoCaderno(
  caderno: Colecao,
  fontes: FontesCaderno
): ConteudoCadernoResolvido {
  const incluirTodasMarcacoesDosArtigos = caderno.incluirTodasMarcacoesDosArtigos !== false;
  const mapaCodigos = new Map(fontes.codigos.map((c) => [c.id, c]));
  const mapaArtigos = new Map(fontes.artigos.map((a) => [a.id, a]));

  const setArtigosExplicitos = new Set(caderno.artigoIds || []);
  const setGrifosExplicitos = new Set(caderno.grifoIds || []);
  const setAnotacoesExplicitas = new Set(caderno.anotacaoIds || []);

  const grifosPorArtigo = new Map<string, Grifo[]>();
  const artigosComGrifoSelecionado = new Set<string>();
  let totalGrifos = 0;

  for (const grifo of fontes.grifos) {
    const pertence =
      setGrifosExplicitos.has(grifo.id) ||
      (incluirTodasMarcacoesDosArtigos && setArtigosExplicitos.has(grifo.artigoId));
    if (!pertence) continue;
    if (!mapaArtigos.has(grifo.artigoId)) continue;

    const arr = grifosPorArtigo.get(grifo.artigoId) || [];
    arr.push(grifo);
    grifosPorArtigo.set(grifo.artigoId, arr);
    artigosComGrifoSelecionado.add(grifo.artigoId);
    totalGrifos += 1;
  }

  for (const [, lista] of grifosPorArtigo) {
    lista.sort((a, b) => a.inicio - b.inicio || a.criadoEm - b.criadoEm);
  }

  const anotacoesPorArtigo = new Map<string, Anotacao[]>();
  const artigosComNotaSelecionada = new Set<string>();
  let totalAnotacoesArtigo = 0;

  for (const nota of fontes.anotacoes) {
    const pertence =
      setAnotacoesExplicitas.has(nota.id) ||
      (incluirTodasMarcacoesDosArtigos && setArtigosExplicitos.has(nota.artigoId));
    if (!pertence) continue;
    if (!mapaArtigos.has(nota.artigoId)) continue;

    const arr = anotacoesPorArtigo.get(nota.artigoId) || [];
    arr.push(nota);
    anotacoesPorArtigo.set(nota.artigoId, arr);
    artigosComNotaSelecionada.add(nota.artigoId);
    totalAnotacoesArtigo += 1;
  }

  for (const [, lista] of anotacoesPorArtigo) {
    lista.sort((a, b) => a.criadoEm - b.criadoEm);
  }

  const artigosOrdenados: ArtigoResolvidoCaderno[] = [];
  const adicionados = new Set<string>();

  const adicionarArtigoSeExiste = (artigoId: string, explicitoNoCaderno: boolean) => {
    if (adicionados.has(artigoId)) return;
    const art = mapaArtigos.get(artigoId);
    if (!art) return;
    adicionados.add(artigoId);
    artigosOrdenados.push({
      artigo: art,
      codigo: mapaCodigos.get(art.codigoId),
      explicitoNoCaderno,
    });
  };

  for (const artigoId of caderno.artigoIds || []) {
    adicionarArtigoSeExiste(artigoId, true);
  }

  // Artigos cujos grifos/anotações foram fixados diretamente no caderno sem adicionar o artigo inteiro
  const extrasOrdenados = Array.from(
    new Set([...artigosComGrifoSelecionado, ...artigosComNotaSelecionada])
  )
    .filter((id) => !adicionados.has(id))
    .map((id) => mapaArtigos.get(id))
    .filter((a): a is Artigo => Boolean(a))
    .sort((a, b) => {
      const codA = mapaCodigos.get(a.codigoId)?.ordem ?? 9999;
      const codB = mapaCodigos.get(b.codigoId)?.ordem ?? 9999;
      if (codA !== codB) return codA - codB;
      return a.ordem - b.ordem;
    });

  for (const art of extrasOrdenados) {
    adicionarArtigoSeExiste(art.id, false);
  }

  const notasLivres = Array.isArray(caderno.notasLivres) ? [...caderno.notasLivres] : [];

  const codigoIdsPresentes = new Set<string>();
  for (const item of artigosOrdenados) {
    codigoIdsPresentes.add(item.artigo.codigoId);
  }
  for (const nota of notasLivres) {
    if (nota.codigoId) {
      codigoIdsPresentes.add(nota.codigoId);
    }
  }

  const codigosEnvolvidos = Array.from(codigoIdsPresentes)
    .map((id) => mapaCodigos.get(id))
    .filter((c): c is Codigo => Boolean(c))
    .sort((a, b) => a.ordem - b.ordem);

  const siglasPorCodigoId: Record<string, string> = {};
  const nomesPorCodigoId: Record<string, string> = {};
  for (const cod of fontes.codigos) {
    siglasPorCodigoId[cod.id] = cod.sigla || cod.nome;
    nomesPorCodigoId[cod.id] = cod.nome;
  }

  return {
    caderno,
    incluirTodasMarcacoesDosArtigos,
    artigosOrdenados,
    grifosPorArtigo,
    anotacoesPorArtigo,
    notasLivres,
    codigosEnvolvidos,
    siglasPorCodigoId,
    nomesPorCodigoId,
    estatisticas: {
      totalArtigos: artigosOrdenados.length,
      totalGrifos,
      totalAnotacoesArtigo,
      totalNotasLivres: notasLivres.length,
      totalCodigos: codigosEnvolvidos.length,
    },
  };
}

export function prepararDadosExportacaoCaderno(
  caderno: Colecao,
  fontes: FontesCaderno,
  cores: CorConfig[],
  opcoesParciais: Omit<OpcoesExportacao, 'codigoId'>
): DadosExportacaoPreparados {
  const resolvido = resolverConteudoCaderno(caderno, fontes);

  let artigosFiltrados = resolvido.artigosOrdenados.map((item) => item.artigo);

  if (opcoesParciais.escopo === 'somente_marcados' || !opcoesParciais.incluirArtigosSemMarcacoes) {
    artigosFiltrados = artigosFiltrados.filter(
      (a) =>
        (resolvido.grifosPorArtigo.get(a.id)?.length || 0) > 0 ||
        (resolvido.anotacoesPorArtigo.get(a.id)?.length || 0) > 0
    );
  }

  const codigoSintetico: Codigo = {
    id: caderno.id,
    nome: caderno.nome,
    sigla: 'CADERNO',
    descricao: caderno.descricao,
    tags: caderno.tags,
    totalArtigos: artigosFiltrados.length,
    ordem: 0,
    criadoEm: caderno.criadoEm,
    atualizadoEm: caderno.atualizadoEm,
    syncVersion: 1,
  };

  const cadernoMeta: CadernoExportMeta = {
    id: caderno.id,
    nome: caderno.nome,
    descricao: caderno.descricao,
    cor: obterCorCadernoSegura(caderno.cor),
    incluirTodasMarcacoesDosArtigos: resolvido.incluirTodasMarcacoesDosArtigos,
    notasLivres: resolvido.notasLivres,
    siglasPorCodigoId: resolvido.siglasPorCodigoId,
    nomesPorCodigoId: resolvido.nomesPorCodigoId,
  };

  return {
    codigo: codigoSintetico,
    cores,
    artigosFiltrados,
    grifosPorArtigo: resolvido.grifosPorArtigo,
    anotacoesPorArtigo: resolvido.anotacoesPorArtigo,
    opcoes: {
      ...opcoesParciais,
      codigoId: caderno.id,
    },
    cadernoMeta,
  };
}
