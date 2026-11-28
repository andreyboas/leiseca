import { describe, expect, it } from 'vitest';
import {
  computarDiffArtigosSenado,
  construirHistoricoInicialSenado,
  extrairDataDeTextoLegislativo,
  extrairEventosLegislativosDoArtigo,
  normalizarNumeroArtigoParaComparacao,
} from '@/src/services/senadoDiff';
import type { Artigo } from '@/src/types/domain';

function criarArtigoTeste(
  numero: string,
  blocosTexto: Array<{ id: string; tipo?: 'caput' | 'paragrafo' | 'inciso'; rotulo: string; texto: string }>,
  ordem = 0
): Artigo {
  const blocos = blocosTexto.map((b, idx) => ({
    id: b.id,
    tipo: b.tipo ?? (idx === 0 ? 'caput' : 'paragrafo'),
    rotulo: b.rotulo,
    texto: b.texto,
    nivel: idx === 0 ? 0 : 1,
  }));

  return {
    id: `art_${numero}_${ordem}`,
    codigoId: 'cod_cf',
    numero,
    numeroSort: Number.parseInt(numero, 10) || ordem,
    ordem,
    tipoUnidade: 'artigo',
    hierarquia: {},
    blocos,
    textoIntegral: blocos
      .map((b) => (b.tipo === 'caput' ? b.texto : `${b.rotulo} ${b.texto}`))
      .join('\n'),
    favorito: false,
    atualizadoEm: 1700000000000,
  };
}

describe('senadoDiff', () => {
  it('normaliza números de artigos para cruzamento entre vides e leitor', () => {
    expect(normalizarNumeroArtigoParaComparacao('Art. 7º')).toBe('7');
    expect(normalizarNumeroArtigoParaComparacao('Art. 7, § 2')).toBe('7');
    expect(normalizarNumeroArtigoParaComparacao('1.015')).toBe('1015');
    expect(normalizarNumeroArtigoParaComparacao('Art. 121-A')).toBe('121-A');
  });

  it('extrai datas em DD/MM/AAAA e por extenso de remissões legislativas', () => {
    expect(
      extrairDataDeTextoLegislativo('Incluído pela Emenda Constitucional nº 136, de 09/09/2025')
    ).toBe('09/09/2025');
    expect(
      extrairDataDeTextoLegislativo('Revogado pela Lei nº 13.146, de 6 de julho de 2015')
    ).toBe('06/07/2015');
  });

  it('extrai eventos de adição, revogação e alteração das remissões do artigo', () => {
    const art = criarArtigoTeste('6º', [
      {
        id: 'b1',
        rotulo: 'Caput',
        texto:
          'São direitos sociais a educação e a saúde. (Redação dada pela Emenda Constitucional nº 90, de 15/09/2015)',
      },
      {
        id: 'b2',
        tipo: 'paragrafo',
        rotulo: 'Parágrafo único',
        texto:
          'Todo brasileiro terá direito a renda básica familiar. (Incluído pela Emenda Constitucional nº 114, de 16/12/2021)',
      },
      {
        id: 'b3',
        tipo: 'inciso',
        rotulo: 'I',
        texto: '(Revogado pela Lei nº 14.000, de 10/03/2020)',
      },
    ]);

    const eventos = extrairEventosLegislativosDoArtigo(art);
    expect(eventos).toHaveLength(3);

    const alt = eventos.find((e) => e.tipo === 'alterado');
    const add = eventos.find((e) => e.tipo === 'adicionado');
    const rev = eventos.find((e) => e.tipo === 'revogado');

    expect(alt?.dataEvento).toBe('15/09/2015');
    expect(alt?.normaAlteradora).toContain('Emenda Constitucional nº 90');

    expect(add?.dataEvento).toBe('16/12/2021');
    expect(add?.normaAlteradora).toContain('Emenda Constitucional nº 114');

    expect(rev?.dataEvento).toBe('10/03/2020');
    expect(rev?.normaAlteradora).toContain('Lei nº 14.000');
  });

  it('detecta novos artigos, parágrafos adicionados, artigos revogados e alterações com datas do Senado', () => {
    const antigos: Artigo[] = [
      criarArtigoTeste('7º', [{ id: 'a1', rotulo: 'Caput', texto: 'Direitos dos trabalhadores.' }], 0),
      criarArtigoTeste('10', [{ id: 'a2', rotulo: 'Caput', texto: 'Disposição antiga que será revogada.' }], 1),
      criarArtigoTeste('20', [{ id: 'a3', rotulo: 'Caput', texto: 'Texto original do artigo 20.' }], 2),
    ];

    const novos: Artigo[] = [
      criarArtigoTeste(
        '7º',
        [
          { id: 'n1', rotulo: 'Caput', texto: 'Direitos dos trabalhadores.' },
          { id: 'n2', tipo: 'paragrafo', rotulo: '§ 2º', texto: 'Novo parágrafo incluído pela EC 141.' },
        ],
        0
      ),
      criarArtigoTeste('20', [{ id: 'n3', rotulo: 'Caput', texto: 'Texto atualizado do artigo 20 pela EC 141.' }], 1),
      criarArtigoTeste('250-A', [{ id: 'n4', rotulo: 'Caput', texto: 'Novo artigo constitucional adicionado.' }], 2),
    ];

    const { historico, diffDetectado, resumoUltimaAtualizacao } = computarDiffArtigosSenado({
      artigosAntigos: antigos,
      artigosNovos: novos,
      alteracoesApi: [
        {
          norma: 'Emenda Constitucional nº 141 de 16/10/2026',
          dataAssinatura: '16/10/2026',
          dataPublicacao: '16/10/2026',
          dispositivo: 'Art. 7, § 2',
          operacao: 'Acréscimo',
          tipo: 'adicionado',
        },
        {
          norma: 'Emenda Constitucional nº 141 de 16/10/2026',
          dataAssinatura: '16/10/2026',
          dataPublicacao: '16/10/2026',
          dispositivo: 'Art. 10',
          operacao: 'Revogação',
          tipo: 'revogado',
        },
      ],
      detectadoEm: 1792150000000,
    });

    expect(diffDetectado.some((d) => d.tipo === 'adicionado' && d.artigoNumero === '7º')).toBe(true);
    expect(diffDetectado.some((d) => d.tipo === 'adicionado' && d.artigoNumero === '250-A')).toBe(true);
    expect(diffDetectado.some((d) => d.tipo === 'revogado' && d.artigoNumero === '10')).toBe(true);
    expect(diffDetectado.some((d) => d.tipo === 'alterado' && d.artigoNumero === '20')).toBe(true);

    const addArt7 = diffDetectado.find((d) => d.tipo === 'adicionado' && d.artigoNumero === '7º');
    expect(addArt7?.dataEvento).toBe('16/10/2026');
    expect(addArt7?.normaAlteradora).toBe('Emenda Constitucional nº 141 de 16/10/2026');

    const revArt10 = diffDetectado.find((d) => d.tipo === 'revogado' && d.artigoNumero === '10');
    expect(revArt10?.dataEvento).toBe('16/10/2026');

    expect(resumoUltimaAtualizacao?.adicionados).toBeGreaterThanOrEqual(2);
    expect(resumoUltimaAtualizacao?.revogados).toBeGreaterThanOrEqual(1);
    expect(resumoUltimaAtualizacao?.alterados).toBeGreaterThanOrEqual(1);
    expect(historico.every((h) => h.novoNaUltimaAtualizacao === true || h.origem === 'senado_vides')).toBe(true);
  });

  it('consolida histórico inicial combinando vides do Senado e remissões inline', () => {
    const artigos = [
      criarArtigoTeste('155', [
        { id: 'c1', rotulo: 'Caput', texto: 'Subtrair coisa alheia móvel.' },
        { id: 'c2', tipo: 'paragrafo', rotulo: '§ 10', texto: 'Aumento de pena. (Incluído pela Lei nº 15.517, de 22/09/2026)' },
      ]),
    ];

    const historico = construirHistoricoInicialSenado({
      artigos,
      alteracoesApi: [
        {
          norma: 'Lei nº 15.517 de 22/09/2026',
          dataAssinatura: '22/09/2026',
          dataPublicacao: '23/09/2026',
          dispositivo: 'Art. 155, § 10',
          operacao: 'Acréscimo',
          tipo: 'adicionado',
        },
      ],
    });

    expect(historico.length).toBeGreaterThanOrEqual(1);
    expect(historico[0].tipo).toBe('adicionado');
    expect(historico[0].dataEvento).toBe('22/09/2026');
  });
});
