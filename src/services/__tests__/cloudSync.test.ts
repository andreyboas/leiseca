import { describe, expect, it } from 'vitest';
import {
  decidirEstrategiaSincronizacaoInicial,
  deveProcessarSnapshotRemoto,
  garantirIdSeguro,
  prepararAnotacaoNuvem,
  prepararAppConfigNuvem,
  prepararArtigoNuvem,
  prepararCodigoNuvem,
  prepararColecaoNuvem,
  prepararGrifoNuvem,
  prepararMapaMentalNuvem,
  prepararPastaNuvem,
  prepararProgressoNuvem,
  prepararTagNuvem,
  sanitizarParaFirestore,
} from '@/src/services/cloudSync';
import { CONFIGURACAO_PADRAO } from '@/src/db/database';
import type {
  Anotacao,
  Artigo,
  Codigo,
  Colecao,
  Grifo,
  MapaMental,
  Pasta,
  Progresso,
} from '@/src/types/domain';

describe('cloudSync — estratégia de sincronização entre dispositivos', () => {
  it('limpa dados locais e baixa tudo quando há troca de conta', () => {
    const res = decidirEstrategiaSincronizacaoInicial({
      uid: 'user_B',
      lastLocalUid: 'user_A',
      localRevs: { studyRev: 5, contentRev: 2 },
      remoteRevs: { studyRev: 1, contentRev: 1 },
      localHasUserData: true,
      remoteHasAnyData: true,
    });
    expect(res).toEqual({
      estrategia: 'limpar_e_baixar_tudo',
      pullStudy: true,
      pullContent: true,
    });
  });

  it('baixa tudo em um novo navegador/dispositivo quando a conta já tem dados na nuvem', () => {
    const res = decidirEstrategiaSincronizacaoInicial({
      uid: 'user_A',
      lastLocalUid: null,
      localRevs: { studyRev: 0, contentRev: 0 },
      remoteRevs: { studyRev: 3, contentRev: 2 },
      localHasUserData: false,
      remoteHasAnyData: true,
    });
    expect(res).toEqual({
      estrategia: 'limpar_e_baixar_tudo',
      pullStudy: true,
      pullContent: true,
    });
  });

  it('retorna em_dia sem baixar coleções quando as revisões locais batem com as remotas', () => {
    const res = decidirEstrategiaSincronizacaoInicial({
      uid: 'user_A',
      lastLocalUid: 'user_A',
      localRevs: { studyRev: 4, contentRev: 2 },
      remoteRevs: { studyRev: 4, contentRev: 2 },
      localHasUserData: true,
      remoteHasAnyData: true,
    });
    expect(res).toEqual({
      estrategia: 'em_dia',
      pullStudy: false,
      pullContent: false,
    });
  });

  it('baixa apenas o grupo de estudo quando apenas syncStudyRev mudou', () => {
    const res = decidirEstrategiaSincronizacaoInicial({
      uid: 'user_A',
      lastLocalUid: 'user_A',
      localRevs: { studyRev: 4, contentRev: 2 },
      remoteRevs: { studyRev: 5, contentRev: 2 },
      localHasUserData: true,
      remoteHasAnyData: true,
    });
    expect(res).toEqual({
      estrategia: 'baixar_desatualizado',
      pullStudy: true,
      pullContent: false,
    });
  });

  it('envia dados locais existentes para a nuvem no primeiro login quando a nuvem ainda está vazia', () => {
    const res = decidirEstrategiaSincronizacaoInicial({
      uid: 'user_A',
      lastLocalUid: null,
      localRevs: { studyRev: 0, contentRev: 0 },
      remoteRevs: { studyRev: 0, contentRev: 0 },
      localHasUserData: true,
      remoteHasAnyData: false,
    });
    expect(res).toEqual({
      estrategia: 'enviar_local_para_nuvem',
      pullStudy: false,
      pullContent: false,
    });
  });
});

describe('cloudSync — sanitização e conformidade com blueprint/regras', () => {
  const uid = 'user_123';

  it('valida IDs seguros e rejeita caracteres malformados', () => {
    expect(garantirIdSeguro('cod_abc-123')).toBe('cod_abc-123');
    expect(garantirIdSeguro('invalid$id')).toBeNull();
    expect(garantirIdSeguro('../etc/passwd')).toBeNull();
    expect(garantirIdSeguro('')).toBeNull();
    expect(garantirIdSeguro('a'.repeat(129))).toBeNull();
  });

  it('remove undefined, chaves de protótipo e normaliza números não finitos', () => {
    const bruto = JSON.parse('{"a": 1, "__proto__": {"admin": true}, "nested": {"ok": "sim"}}');
    bruto.undef = undefined;
    bruto.nan = Number.NaN;
    bruto.lista = [1, undefined, 'x'];

    const limpo = sanitizarParaFirestore(bruto);
    expect(Object.prototype.hasOwnProperty.call(limpo, '__proto__')).toBe(false);
    expect('undef' in limpo).toBe(false);
    expect(limpo.nan).toBe(0);
    expect(limpo.lista).toEqual([1, 'x']);
    expect(limpo.nested).toEqual({ ok: 'sim' });
  });

  it('prepara Codigo sem textoBrutoOriginal e respeita limites de string', () => {
    const codigo: Codigo = {
      id: 'cod_1',
      nome: 'C'.repeat(500),
      sigla: 'CF',
      pastaId: 'pasta_raiz_vade_mecum',
      tipoDocumento: 'lei_codigo',
      textoBrutoOriginal: 'TEXTO GIGANTE QUE NAO DEVE IR PARA O DOCUMENTO',
      totalArtigos: 10,
      ordem: 0,
      criadoEm: 1000,
      atualizadoEm: 2000,
      syncVersion: 1,
    };

    const docNuvem = prepararCodigoNuvem(codigo, uid)!;
    expect(docNuvem.ownerUid).toBe(uid);
    expect('textoBrutoOriginal' in docNuvem).toBe(false);
    expect((docNuvem.nome as string).length).toBe(400);
  });

  it('prepara Artigo sem rawText/text e limita blocos e textoIntegral', () => {
    const artigo: Artigo = {
      id: 'art_1',
      codigoId: 'cod_1',
      numero: '5º',
      numeroSort: 5,
      ordem: 0,
      hierarquia: { titulo: 'Dos Direitos' },
      blocos: [{ id: 'blk_0', tipo: 'caput', rotulo: 'Caput', texto: 'Todos são iguais.', nivel: 0 }],
      textoIntegral: 'X'.repeat(300000),
      rawText: 'RAW',
      text: 'TEXT',
      favorito: true,
      atualizadoEm: 2000,
    };

    const docNuvem = prepararArtigoNuvem(artigo, uid)!;
    expect('rawText' in docNuvem).toBe(false);
    expect('text' in docNuvem).toBe(false);
    expect((docNuvem.textoIntegral as string).length).toBe(250000);
    expect(docNuvem.ownerUid).toBe(uid);
  });

  it('omite parentId quando null em PastaUsuario', () => {
    const pasta: Pasta = {
      id: 'pst_1',
      nome: 'Raiz',
      parentId: null,
      fixa: true,
      ordem: 0,
      criadoEm: 1000,
      atualizadoEm: 1000,
    };
    const docNuvem = prepararPastaNuvem(pasta, uid)!;
    expect('parentId' in docNuvem).toBe(false);
    expect(docNuvem.ownerUid).toBe(uid);
  });

  it('sanitiza HTML de Anotacao e limita quantidade de tags', () => {
    const anotacao: Anotacao = {
      id: 'ant_1',
      codigoId: 'cod_1',
      artigoId: 'art_1',
      conteudoHtml: '<p>Nota</p><script>alert(1)</script>',
      conteudoTexto: 'Nota',
      tags: Array.from({ length: 40 }, (_, i) => `tag_${i}`),
      criadoEm: 1000,
      atualizadoEm: 2000,
    };
    const docNuvem = prepararAnotacaoNuvem(anotacao, uid)!;
    expect(docNuvem.conteudoHtml).toBe('<p>Nota</p>');
    expect((docNuvem.tags as string[]).length).toBe(30);
  });

  it('prepara appConfig, grifos, tags, colecoes, progressos e mapasMentais com ownerUid válido', () => {
    const cfgDoc = prepararAppConfigNuvem(CONFIGURACAO_PADRAO, uid);
    expect(cfgDoc.id).toBe('default');
    expect(cfgDoc.ownerUid).toBe(uid);

    const grifo: Grifo = {
      id: 'grf_1',
      codigoId: 'cod_1',
      artigoId: 'art_1',
      blocoId: 'blk_0',
      corId: 'amarelo',
      inicio: 0,
      fim: 10,
      trecho: 'trecho',
      contextoAntes: '',
      contextoDepois: '',
      criadoEm: 1000,
      atualizadoEm: 1000,
    };
    expect(prepararGrifoNuvem(grifo, uid)?.ownerUid).toBe(uid);

    expect(prepararTagNuvem({ id: 'tag_1', nome: 'STF', criadoEm: 1000 }, uid)?.nome).toBe('STF');

    const col: Colecao = {
      id: 'col_1',
      nome: 'Revisão Final',
      artigoIds: ['art_1', 'invalid$id'],
      criadoEm: 1000,
      atualizadoEm: 1000,
    };
    expect(prepararColecaoNuvem(col, uid)?.artigoIds).toEqual(['art_1']);

    const prog: Progresso = {
      id: 'art_1',
      artigoId: 'art_1',
      codigoId: 'cod_1',
      status: 'revisar',
      repeticoes: 2,
      acessadoEm: 1000,
    };
    expect(prepararProgressoNuvem(prog, uid)?.status).toBe('revisar');

    const mapa: MapaMental = {
      id: 'mapa_1',
      titulo: 'Controle de Constitucionalidade',
      nos: [
        {
          id: 'no_1',
          titulo: 'ADI',
          x: 10,
          y: 20,
          cor: 'azul',
          forma: 'cartao',
        },
      ],
      conexoes: [],
      criadoEm: 1000,
      atualizadoEm: 1000,
    };
    expect(prepararMapaMentalNuvem(mapa, uid)?.ownerUid).toBe(uid);
  });

  it('ignora snapshots locais pendentes, ecos do mesmo dispositivo e adia puxadas durante mutações em voo', () => {
    expect(
      deveProcessarSnapshotRemoto({
        snapHasPendingWrites: true,
        remoteDeviceId: 'dev_outro',
        localDeviceId: 'dev_local',
        remoteRevs: { studyRev: 10, contentRev: 2 },
        knownLocalRevs: { studyRev: 5, contentRev: 2 },
        hasLocalPendingWork: false,
      })
    ).toEqual({
      processar: false,
      adiarPosFlush: false,
      pullStudy: false,
      pullContent: false,
    });

    expect(
      deveProcessarSnapshotRemoto({
        snapHasPendingWrites: false,
        remoteDeviceId: 'dev_local',
        localDeviceId: 'dev_local',
        remoteRevs: { studyRev: 5, contentRev: 2 },
        knownLocalRevs: { studyRev: 5, contentRev: 2 },
        hasLocalPendingWork: false,
      })
    ).toEqual({
      processar: false,
      adiarPosFlush: false,
      pullStudy: false,
      pullContent: false,
    });

    expect(
      deveProcessarSnapshotRemoto({
        snapHasPendingWrites: false,
        remoteDeviceId: 'dev_outro',
        localDeviceId: 'dev_local',
        remoteRevs: { studyRev: 6, contentRev: 2 },
        knownLocalRevs: { studyRev: 5, contentRev: 2 },
        hasLocalPendingWork: true,
      })
    ).toEqual({
      processar: false,
      adiarPosFlush: true,
      pullStudy: false,
      pullContent: false,
    });

    expect(
      deveProcessarSnapshotRemoto({
        snapHasPendingWrites: false,
        remoteDeviceId: 'dev_outro',
        localDeviceId: 'dev_local',
        remoteRevs: { studyRev: 6, contentRev: 3 },
        knownLocalRevs: { studyRev: 5, contentRev: 2 },
        hasLocalPendingWork: false,
      })
    ).toEqual({
      processar: true,
      adiarPosFlush: false,
      pullStudy: true,
      pullContent: true,
    });
  });
});
