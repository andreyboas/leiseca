import { describe, expect, it } from 'vitest';
import type { Anotacao, Artigo, Codigo, Colecao, CorConfig, Grifo } from '@/src/types/domain';
import {
  COR_CADERNO_PADRAO,
  obterCorCadernoSegura,
  prepararDadosExportacaoCaderno,
  resolverConteudoCaderno,
} from '@/src/utils/cadernoHelpers';

const CORES: CorConfig[] = [
  {
    id: 'amarelo',
    nome: 'Amarelo',
    significado: 'Regra geral',
    hexBg: '#fef08a',
    hexBgDark: 'rgba(234, 179, 8, 0.32)',
    hexBorder: '#eab308',
    atalho: '1',
  },
];

const CODIGOS: Codigo[] = [
  {
    id: 'cod_cf',
    nome: 'Constituição Federal',
    sigla: 'CF/88',
    ordem: 0,
    totalArtigos: 2,
    criadoEm: 1000,
    atualizadoEm: 1000,
    syncVersion: 1,
  },
  {
    id: 'cod_cp',
    nome: 'Código Penal',
    sigla: 'CP',
    ordem: 1,
    totalArtigos: 1,
    criadoEm: 1000,
    atualizadoEm: 1000,
    syncVersion: 1,
  },
];

const ARTIGOS: Artigo[] = [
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
        rotulo: 'Caput',
        nivel: 0,
        texto: 'Todos são iguais perante a lei, sem distinção de qualquer natureza.',
      },
    ],
    textoIntegral: 'Todos são iguais perante a lei, sem distinção de qualquer natureza.',
    favorito: false,
    atualizadoEm: 1000,
  },
  {
    id: 'art_cf_6',
    codigoId: 'cod_cf',
    numero: '6º',
    numeroSort: 6,
    ordem: 1,
    hierarquia: { titulo: 'Título II' },
    blocos: [
      {
        id: 'blk_cf_6',
        tipo: 'caput',
        rotulo: 'Caput',
        nivel: 0,
        texto: 'São direitos sociais a educação, a saúde, a alimentação, o trabalho.',
      },
    ],
    textoIntegral: 'São direitos sociais a educação, a saúde, a alimentação, o trabalho.',
    favorito: false,
    atualizadoEm: 1000,
  },
  {
    id: 'art_cp_121',
    codigoId: 'cod_cp',
    numero: '121',
    numeroSort: 121,
    ordem: 0,
    hierarquia: { titulo: 'Título I' },
    blocos: [
      {
        id: 'blk_cp_121',
        tipo: 'caput',
        rotulo: 'Caput',
        nivel: 0,
        texto: 'Matar alguem: Pena - reclusão, de seis a vinte anos.',
      },
    ],
    textoIntegral: 'Matar alguem: Pena - reclusão, de seis a vinte anos.',
    favorito: false,
    atualizadoEm: 1000,
  },
];

const GRIFOS: Grifo[] = [
  {
    id: 'grf_penal_cf5',
    codigoId: 'cod_cf',
    artigoId: 'art_cf_5',
    blocoId: 'blk_cf_5',
    corId: 'amarelo',
    inicio: 0,
    fim: 31,
    trecho: 'Todos são iguais perante a lei',
    contextoAntes: '',
    contextoDepois: '',
    criadoEm: 1000,
    atualizadoEm: 1000,
  },
  {
    id: 'grf_trib_cf5',
    codigoId: 'cod_cf',
    artigoId: 'art_cf_5',
    blocoId: 'blk_cf_5',
    corId: 'amarelo',
    inicio: 33,
    fim: 50,
    trecho: 'sem distinção de',
    contextoAntes: '',
    contextoDepois: '',
    criadoEm: 2000,
    atualizadoEm: 2000,
  },
  {
    id: 'grf_cp_121',
    codigoId: 'cod_cp',
    artigoId: 'art_cp_121',
    blocoId: 'blk_cp_121',
    corId: 'amarelo',
    inicio: 0,
    fim: 12,
    trecho: 'Matar alguem',
    contextoAntes: '',
    contextoDepois: '',
    criadoEm: 3000,
    atualizadoEm: 3000,
  },
];

const ANOTACOES: Anotacao[] = [
  {
    id: 'not_penal_cf5',
    codigoId: 'cod_cf',
    artigoId: 'art_cf_5',
    conteudoHtml: '<p>Princípio da igualdade no Direito Penal</p>',
    conteudoTexto: 'Princípio da igualdade no Direito Penal',
    tags: [],
    criadoEm: 1000,
    atualizadoEm: 1000,
  },
  {
    id: 'not_trib_cf5',
    codigoId: 'cod_cf',
    artigoId: 'art_cf_5',
    conteudoHtml: '<p>Isonomia tributária (outra disciplina)</p>',
    conteudoTexto: 'Isonomia tributária (outra disciplina)',
    tags: [],
    criadoEm: 2000,
    atualizadoEm: 2000,
  },
];

describe('cadernoHelpers — resolução e isolamento de cadernos específicos', () => {
  it('normaliza cores inválidas para a cor padrão do caderno', () => {
    expect(obterCorCadernoSegura('#0f766e')).toBe('#0f766e');
    expect(obterCorCadernoSegura('cor-invalida')).toBe(COR_CADERNO_PADRAO);
    expect(obterCorCadernoSegura(undefined)).toBe(COR_CADERNO_PADRAO);
  });

  it('no modo completo inclui todas as marcações dos artigos e mantém ordem personalizada', () => {
    const caderno: Colecao = {
      id: 'cad_completo',
      nome: 'Revisão Constitucional e Penal',
      cor: '#1e3a8a',
      artigoIds: ['art_cp_121', 'art_cf_5'],
      grifoIds: [],
      anotacaoIds: [],
      notasLivres: [
        {
          id: 'nl_1',
          titulo: 'Resumo da disciplina',
          conteudoHtml: '<p>Ponto central</p>',
          conteudoTexto: 'Ponto central',
          criadoEm: 1000,
          atualizadoEm: 1000,
        },
      ],
      incluirTodasMarcacoesDosArtigos: true,
      criadoEm: 1000,
      atualizadoEm: 1000,
    };

    const res = resolverConteudoCaderno(caderno, {
      codigos: CODIGOS,
      artigos: ARTIGOS,
      grifos: GRIFOS,
      anotacoes: ANOTACOES,
    });

    expect(res.artigosOrdenados.map((a) => a.artigo.id)).toEqual(['art_cp_121', 'art_cf_5']);
    expect(res.grifosPorArtigo.get('art_cf_5')?.map((g) => g.id)).toEqual([
      'grf_penal_cf5',
      'grf_trib_cf5',
    ]);
    expect(res.anotacoesPorArtigo.get('art_cf_5')?.map((n) => n.id)).toEqual([
      'not_penal_cf5',
      'not_trib_cf5',
    ]);
    expect(res.estatisticas).toEqual({
      totalArtigos: 2,
      totalGrifos: 3,
      totalAnotacoesArtigo: 2,
      totalNotasLivres: 1,
      totalCodigos: 2,
    });
  });

  it('no modo isolado inclui apenas grifos e anotações fixados no caderno e traz artigos de grifos avulsos', () => {
    const caderno: Colecao = {
      id: 'cad_penal',
      nome: 'Direito Penal Isolado',
      cor: '#9f1239',
      artigoIds: ['art_cf_5', 'art_cf_6'],
      grifoIds: ['grf_penal_cf5', 'grf_cp_121'],
      anotacaoIds: ['not_penal_cf5'],
      notasLivres: [],
      incluirTodasMarcacoesDosArtigos: false,
      criadoEm: 1000,
      atualizadoEm: 1000,
    };

    const res = resolverConteudoCaderno(caderno, {
      codigos: CODIGOS,
      artigos: ARTIGOS,
      grifos: GRIFOS,
      anotacoes: ANOTACOES,
    });

    // art_cp_121 entra automaticamente por possuir um grifo fixado no caderno
    expect(res.artigosOrdenados.map((a) => a.artigo.id)).toEqual([
      'art_cf_5',
      'art_cf_6',
      'art_cp_121',
    ]);
    expect(res.artigosOrdenados[2].explicitoNoCaderno).toBe(false);

    // Somente grifos e notas do caderno de Direito Penal devem aparecer no Art. 5º
    expect(res.grifosPorArtigo.get('art_cf_5')?.map((g) => g.id)).toEqual(['grf_penal_cf5']);
    expect(res.anotacoesPorArtigo.get('art_cf_5')?.map((n) => n.id)).toEqual(['not_penal_cf5']);
    expect(res.grifosPorArtigo.get('art_cp_121')?.map((g) => g.id)).toEqual(['grf_cp_121']);
  });

  it('prepara dados de exportação respeitando filtro de artigos sem marcações isoladas', () => {
    const caderno: Colecao = {
      id: 'cad_penal',
      nome: 'Direito Penal Isolado',
      descricao: 'Apenas marcações penais',
      cor: '#9f1239',
      artigoIds: ['art_cf_5', 'art_cf_6'],
      grifoIds: ['grf_penal_cf5'],
      anotacaoIds: ['not_penal_cf5'],
      notasLivres: [
        {
          id: 'nl_penal',
          titulo: 'Introdução Penal',
          conteudoHtml: '<p>Reserva legal</p>',
          conteudoTexto: 'Reserva legal',
          criadoEm: 1000,
          atualizadoEm: 1000,
        },
      ],
      incluirTodasMarcacoesDosArtigos: false,
      criadoEm: 1000,
      atualizadoEm: 1000,
    };

    const apenasMarcados = prepararDadosExportacaoCaderno(
      caderno,
      { codigos: CODIGOS, artigos: ARTIGOS, grifos: GRIFOS, anotacoes: ANOTACOES },
      CORES,
      {
        escopo: 'somente_marcados',
        somenteTrechosGrifados: false,
        incluirTextoIntegral: true,
        incluirArtigosSemMarcacoes: false,
        agrupamento: 'ordem_codigo',
        formato: 'pdf',
      }
    );

    expect(apenasMarcados.artigosFiltrados.map((a) => a.id)).toEqual(['art_cf_5']);
    expect(apenasMarcados.cadernoMeta?.siglasPorCodigoId).toEqual({
      cod_cf: 'CF/88',
      cod_cp: 'CP',
    });
    expect(apenasMarcados.cadernoMeta?.notasLivres).toHaveLength(1);

    const todosDoCaderno = prepararDadosExportacaoCaderno(
      caderno,
      { codigos: CODIGOS, artigos: ARTIGOS, grifos: GRIFOS, anotacoes: ANOTACOES },
      CORES,
      {
        escopo: 'codigo_inteiro',
        somenteTrechosGrifados: false,
        incluirTextoIntegral: true,
        incluirArtigosSemMarcacoes: true,
        agrupamento: 'ordem_codigo',
        formato: 'markdown',
      }
    );

    expect(todosDoCaderno.artigosFiltrados.map((a) => a.id)).toEqual(['art_cf_5', 'art_cf_6']);
    expect(todosDoCaderno.codigo.sigla).toBe('CADERNO');
  });
});
