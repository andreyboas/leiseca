import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  type Timestamp,
  type Unsubscribe,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import {
  CONFIGURACAO_PADRAO,
  db,
  garantirConfiguracaoInicial,
  garantirPastasRaiz,
  normalizarEscalaFonteInterface,
  normalizarTamanhoFonteLeitor,
} from '@/src/db/database';
import { db as firestoreDb, handleFirestoreError, OperationType } from '@/src/firebase';
import type {
  Anotacao,
  Artigo,
  BlocoArtigo,
  Codigo,
  Colecao,
  ConexaoMapaMental,
  ConfiguracaoUsuario,
  Grifo,
  MapaMental,
  NoMapaMental,
  Pasta,
  Progresso,
  Tag,
} from '@/src/types/domain';
import { sanitizarHtmlSeguro } from '@/src/utils/security';

export type ColecaoNuvemNome =
  | 'appConfig'
  | 'pastas'
  | 'codigos'
  | 'artigos'
  | 'grifos'
  | 'anotacoes'
  | 'tags'
  | 'colecoes'
  | 'progressos'
  | 'mapasMentais';

export const COLECOES_ESTUDO: readonly ColecaoNuvemNome[] = [
  'appConfig',
  'pastas',
  'grifos',
  'anotacoes',
  'tags',
  'colecoes',
  'progressos',
  'mapasMentais',
];

export const COLECOES_CONTEUDO: readonly ColecaoNuvemNome[] = [
  'codigos',
  'artigos',
];

const TODAS_COLECOES: readonly ColecaoNuvemNome[] = [
  ...COLECOES_ESTUDO,
  ...COLECOES_CONTEUDO,
];

const COLECOES_ID_DETERMINISTICO = new Set<ColecaoNuvemNome>([
  'appConfig',
  'pastas',
  'progressos',
]);

const CHAVE_ULTIMO_UID = 'leiseca_cloud_last_uid';
const CHAVE_DEVICE_ID = 'leiseca_cloud_device_id';
const CHAVE_REVS_PREFIXO = 'leiseca_cloud_revs_';
const MAX_OPS_POR_LOTE = 400;
const DEBOUNCE_PUSH_MS = 750;
const REGEX_ID_VALIDO = /^[a-zA-Z0-9_\-]{1,128}$/;
const CHAVES_PROTOTIPO = new Set(['__proto__', 'constructor', 'prototype']);

export interface RevisoesSinc {
  studyRev: number;
  contentRev: number;
}

export function deveProcessarSnapshotRemoto(params: {
  snapHasPendingWrites: boolean;
  remoteDeviceId: string;
  localDeviceId: string;
  remoteRevs: RevisoesSinc;
  knownLocalRevs: RevisoesSinc;
  hasLocalPendingWork: boolean;
}): {
  processar: boolean;
  adiarPosFlush: boolean;
  pullStudy: boolean;
  pullContent: boolean;
} {
  if (params.snapHasPendingWrites) {
    return { processar: false, adiarPosFlush: false, pullStudy: false, pullContent: false };
  }
  const pullStudy = params.remoteRevs.studyRev > params.knownLocalRevs.studyRev;
  const pullContent = params.remoteRevs.contentRev > params.knownLocalRevs.contentRev;

  if (
    params.remoteDeviceId === params.localDeviceId &&
    !pullStudy &&
    !pullContent
  ) {
    return { processar: false, adiarPosFlush: false, pullStudy: false, pullContent: false };
  }

  if (!pullStudy && !pullContent) {
    return { processar: false, adiarPosFlush: false, pullStudy: false, pullContent: false };
  }

  if (params.hasLocalPendingWork) {
    return { processar: false, adiarPosFlush: true, pullStudy: false, pullContent: false };
  }

  return { processar: true, adiarPosFlush: false, pullStudy, pullContent };
}

export type EstrategiaSincInicial =
  | 'em_dia'
  | 'baixar_desatualizado'
  | 'limpar_e_baixar_tudo'
  | 'enviar_local_para_nuvem';

export function decidirEstrategiaSincronizacaoInicial(params: {
  uid: string;
  lastLocalUid: string | null;
  localRevs: RevisoesSinc;
  remoteRevs: RevisoesSinc;
  localHasUserData: boolean;
  remoteHasAnyData: boolean;
}): {
  estrategia: EstrategiaSincInicial;
  pullStudy: boolean;
  pullContent: boolean;
} {
  const {
    uid,
    lastLocalUid,
    localRevs,
    remoteRevs,
    localHasUserData,
    remoteHasAnyData,
  } = params;

  if (lastLocalUid && lastLocalUid !== uid) {
    return {
      estrategia: 'limpar_e_baixar_tudo',
      pullStudy: true,
      pullContent: true,
    };
  }

  if (remoteHasAnyData) {
    if (lastLocalUid === uid) {
      const pullStudy = remoteRevs.studyRev !== localRevs.studyRev;
      const pullContent = remoteRevs.contentRev !== localRevs.contentRev;
      if (!pullStudy && !pullContent) {
        return { estrategia: 'em_dia', pullStudy: false, pullContent: false };
      }
      return {
        estrategia: 'baixar_desatualizado',
        pullStudy,
        pullContent,
      };
    }
    return {
      estrategia: 'limpar_e_baixar_tudo',
      pullStudy: true,
      pullContent: true,
    };
  }

  if (localHasUserData) {
    return {
      estrategia: 'enviar_local_para_nuvem',
      pullStudy: false,
      pullContent: false,
    };
  }

  return { estrategia: 'em_dia', pullStudy: false, pullContent: false };
}

export function garantirIdSeguro(id: unknown): string | null {
  if (typeof id !== 'string') return null;
  const limpo = id.trim();
  return REGEX_ID_VALIDO.test(limpo) ? limpo : null;
}

function limitarTexto(valor: unknown, max: number, fallback = ''): string {
  if (typeof valor !== 'string') return fallback;
  return valor.length > max ? valor.slice(0, max) : valor;
}

function numeroFinito(valor: unknown, fallback = 0): number {
  return typeof valor === 'number' && Number.isFinite(valor) ? valor : fallback;
}

export function sanitizarParaFirestore<T>(valor: T, profundidade = 0): T {
  if (profundidade > 24 || valor === null || valor === undefined) {
    return valor;
  }
  if (typeof valor === 'number') {
    return (Number.isFinite(valor) ? valor : 0) as unknown as T;
  }
  if (typeof valor !== 'object') {
    return valor;
  }
  if (Array.isArray(valor)) {
    const arr: unknown[] = [];
    for (const item of valor) {
      if (item === undefined) continue;
      arr.push(sanitizarParaFirestore(item, profundidade + 1));
    }
    return arr as unknown as T;
  }
  const obj = valor as Record<string, unknown>;
  // Preserva instâncias especiais do Firestore (Timestamp / FieldValue)
  if (
    typeof obj.toDate === 'function' ||
    typeof obj._methodName === 'string' ||
    obj.constructor?.name === 'FieldValue'
  ) {
    return valor;
  }

  const limpo: Record<string, unknown> = {};
  for (const [chave, val] of Object.entries(obj)) {
    if (CHAVES_PROTOTIPO.has(chave) || val === undefined) continue;
    limpo[chave] = sanitizarParaFirestore(val, profundidade + 1);
  }
  return limpo as T;
}

export function prepararAppConfigNuvem(
  cfg: ConfiguracaoUsuario,
  ownerUid: string
): Record<string, unknown> {
  const id = garantirIdSeguro(cfg.id) || 'default';
  const coresBase = Array.isArray(cfg.cores) && cfg.cores.length > 0 ? cfg.cores : CONFIGURACAO_PADRAO.cores;
  const cores = coresBase.slice(0, 20).map((c) =>
    sanitizarParaFirestore({
      id: limitarTexto(c.id, 80, 'cor'),
      nome: limitarTexto(c.nome, 40, 'Marcador'),
      significado: limitarTexto(c.significado, 100, ''),
      hexBg: limitarTexto(c.hexBg, 60, '#fef08a'),
      hexBgDark: limitarTexto(c.hexBgDark, 60, 'rgba(234, 179, 8, 0.32)'),
      hexBorder: limitarTexto(c.hexBorder, 60, '#eab308'),
      atalho: limitarTexto(c.atalho, 10, ''),
      ...(typeof c.personalizada === 'boolean' ? { personalizada: c.personalizada } : {}),
    })
  );

  const historico = Array.isArray(cfg.historicoDiario)
    ? cfg.historicoDiario.slice(-90).map((h) => ({
        data: limitarTexto(h.data, 20),
        artigosEstudados: numeroFinito(h.artigosEstudados, 0),
        grifosCriados: numeroFinito(h.grifosCriados, 0),
        anotacoesCriadas: numeroFinito(h.anotacoesCriadas, 0),
      }))
    : [];

  const ultimoCodigoId = garantirIdSeguro(cfg.ultimoCodigoId);
  const ultimoArtigoId = garantirIdSeguro(cfg.ultimoArtigoId);

  return sanitizarParaFirestore({
    id,
    ownerUid,
    cores,
    preferencias: sanitizarParaFirestore({
      ...CONFIGURACAO_PADRAO.preferencias,
      ...(cfg.preferencias || {}),
      familiaFonte: 'sans',
      tamanhoFonte: normalizarTamanhoFonteLeitor(cfg.preferencias?.tamanhoFonte),
      escalaFonteInterface: normalizarEscalaFonteInterface(
        cfg.preferencias?.escalaFonteInterface
      ),
    }),
    metaDiariaArtigos: Math.max(
      1,
      Math.min(500, Math.round(numeroFinito(cfg.metaDiariaArtigos, 15)))
    ),
    ...(ultimoCodigoId ? { ultimoCodigoId } : {}),
    ...(ultimoArtigoId ? { ultimoArtigoId } : {}),
    tutorialConcluido: Boolean(cfg.tutorialConcluido),
    historicoDiario: historico,
    atualizadoEm: numeroFinito(cfg.atualizadoEm, Date.now()),
  });
}

export function prepararPastaNuvem(
  pasta: Pasta,
  ownerUid: string
): Record<string, unknown> | null {
  const id = garantirIdSeguro(pasta.id);
  if (!id) return null;
  const parentId = garantirIdSeguro(pasta.parentId);
  const tipoSistema =
    typeof pasta.tipoSistema === 'string' && pasta.tipoSistema.trim()
      ? limitarTexto(pasta.tipoSistema.trim(), 40)
      : undefined;

  return sanitizarParaFirestore({
    id,
    ownerUid,
    nome: limitarTexto(pasta.nome.trim() || 'Pasta', 200),
    ...(parentId ? { parentId } : {}),
    ...(tipoSistema ? { tipoSistema } : {}),
    ...(typeof pasta.fixa === 'boolean' ? { fixa: pasta.fixa } : {}),
    ordem: numeroFinito(pasta.ordem, 0),
    criadoEm: numeroFinito(pasta.criadoEm, Date.now()),
    atualizadoEm: numeroFinito(pasta.atualizadoEm, Date.now()),
  });
}

export function prepararCodigoNuvem(
  codigo: Codigo,
  ownerUid: string
): Record<string, unknown> | null {
  const id = garantirIdSeguro(codigo.id);
  if (!id) return null;
  const pastaId = garantirIdSeguro(codigo.pastaId);

  const historico = Array.isArray(codigo.historicoAlteracoesSenado)
    ? codigo.historicoAlteracoesSenado.slice(0, 500)
    : undefined;

  return sanitizarParaFirestore({
    id,
    ownerUid,
    nome: limitarTexto((codigo.nome || 'Documento').trim() || 'Documento', 400),
    sigla: limitarTexto((codigo.sigla || 'DOC').trim() || 'DOC', 80),
    ...(pastaId ? { pastaId } : {}),
    ...(codigo.tipoDocumento
      ? { tipoDocumento: limitarTexto(codigo.tipoDocumento, 40) }
      : {}),
    ...(typeof codigo.descricao === 'string'
      ? { descricao: limitarTexto(codigo.descricao, 2000) }
      : {}),
    ...(typeof codigo.fonteArquivo === 'string'
      ? { fonteArquivo: limitarTexto(codigo.fonteArquivo, 300) }
      : {}),
    ...(codigo.origem === 'arquivo_local' || codigo.origem === 'senado_federal'
      ? { origem: codigo.origem }
      : {}),
    ...(typeof codigo.senadoUrn === 'string'
      ? { senadoUrn: limitarTexto(codigo.senadoUrn, 300) }
      : {}),
    ...(typeof codigo.senadoUrl === 'string'
      ? { senadoUrl: limitarTexto(codigo.senadoUrl, 500) }
      : {}),
    ...(typeof codigo.senadoDataAtualizacao === 'string'
      ? { senadoDataAtualizacao: limitarTexto(codigo.senadoDataAtualizacao, 80) }
      : {}),
    ...(typeof codigo.senadoHashConteudo === 'string'
      ? { senadoHashConteudo: limitarTexto(codigo.senadoHashConteudo, 200) }
      : {}),
    ...(typeof codigo.ultimaSincronizacaoEm === 'number'
      ? { ultimaSincronizacaoEm: numeroFinito(codigo.ultimaSincronizacaoEm, Date.now()) }
      : {}),
    ...(historico ? { historicoAlteracoesSenado: historico } : {}),
    ...(codigo.resumoUltimaAtualizacao
      ? { resumoUltimaAtualizacao: codigo.resumoUltimaAtualizacao }
      : {}),
    ...(typeof codigo.hifenizacaoVersao === 'number'
      ? { hifenizacaoVersao: numeroFinito(codigo.hifenizacaoVersao, 3) }
      : {}),
    ...(Array.isArray(codigo.tags)
      ? {
          tags: Array.from(
            new Set(
              codigo.tags
                .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
                .map((t) => limitarTexto(t.trim(), 100))
            )
          ).slice(0, 5),
        }
      : {}),
    totalArtigos: numeroFinito(codigo.totalArtigos, 0),
    ordem: numeroFinito(codigo.ordem, 0),
    criadoEm: numeroFinito(codigo.criadoEm, Date.now()),
    atualizadoEm: numeroFinito(codigo.atualizadoEm, Date.now()),
    syncVersion: numeroFinito(codigo.syncVersion, 1),
  });
}

export function prepararArtigoNuvem(
  artigo: Artigo,
  ownerUid: string
): Record<string, unknown> | null {
  const id = garantirIdSeguro(artigo.id);
  const codigoId = garantirIdSeguro(artigo.codigoId);
  if (!id || !codigoId) return null;

  const blocos: BlocoArtigo[] = Array.isArray(artigo.blocos)
    ? artigo.blocos.slice(0, 1000).map((b) => ({
        id: limitarTexto(b.id || 'blk', 128),
        tipo: b.tipo || 'caput',
        rotulo: limitarTexto(b.rotulo || '', 120),
        texto: limitarTexto(b.texto || '', 60000),
        nivel: numeroFinito(b.nivel, 0),
      }))
    : [];

  const reunioes = Array.isArray(artigo.reunioesHifen)
    ? artigo.reunioesHifen.slice(0, 300)
    : undefined;

  return sanitizarParaFirestore({
    id,
    ownerUid,
    codigoId,
    numero: limitarTexto((artigo.numero || '1').trim() || '1', 120),
    numeroSort: numeroFinito(artigo.numeroSort, 0),
    ordem: numeroFinito(artigo.ordem, 0),
    ...(artigo.tipoUnidade
      ? { tipoUnidade: limitarTexto(artigo.tipoUnidade, 40) }
      : {}),
    ...(artigo.subtipoMeta ? { subtipoMeta: artigo.subtipoMeta } : {}),
    hierarquia: artigo.hierarquia && typeof artigo.hierarquia === 'object' ? artigo.hierarquia : {},
    ...(typeof artigo.epigrafe === 'string' && artigo.epigrafe.length > 0
      ? { epigrafe: limitarTexto(artigo.epigrafe, 600) }
      : {}),
    blocos,
    textoIntegral: limitarTexto(artigo.textoIntegral || '', 250000),
    ...(reunioes ? { reunioesHifen: reunioes } : {}),
    ...(Array.isArray(artigo.tags)
      ? {
          tags: Array.from(
            new Set(
              artigo.tags
                .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
                .map((t) => limitarTexto(t.trim(), 100))
            )
          ).slice(0, 5),
        }
      : {}),
    favorito: Boolean(artigo.favorito),
    atualizadoEm: numeroFinito(artigo.atualizadoEm, Date.now()),
  });
}

export function prepararGrifoNuvem(
  grifo: Grifo,
  ownerUid: string
): Record<string, unknown> | null {
  const id = garantirIdSeguro(grifo.id);
  const codigoId = garantirIdSeguro(grifo.codigoId);
  const artigoId = garantirIdSeguro(grifo.artigoId);
  if (!id || !codigoId || !artigoId) return null;

  return sanitizarParaFirestore({
    id,
    ownerUid,
    codigoId,
    artigoId,
    blocoId: limitarTexto((grifo.blocoId || 'blk_0').trim() || 'blk_0', 128),
    corId: limitarTexto((grifo.corId || 'amarelo').trim() || 'amarelo', 80),
    inicio: numeroFinito(grifo.inicio, 0),
    fim: numeroFinito(grifo.fim, 0),
    trecho: limitarTexto(grifo.trecho || '', 20000),
    contextoAntes: limitarTexto(grifo.contextoAntes || '', 500),
    contextoDepois: limitarTexto(grifo.contextoDepois || '', 500),
    criadoEm: numeroFinito(grifo.criadoEm, Date.now()),
    atualizadoEm: numeroFinito(grifo.atualizadoEm, Date.now()),
  });
}

export function prepararAnotacaoNuvem(
  anotacao: Anotacao,
  ownerUid: string
): Record<string, unknown> | null {
  const id = garantirIdSeguro(anotacao.id);
  const codigoId = garantirIdSeguro(anotacao.codigoId);
  const artigoId = garantirIdSeguro(anotacao.artigoId);
  if (!id || !codigoId || !artigoId) return null;

  const tags = Array.isArray(anotacao.tags)
    ? anotacao.tags
        .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
        .map((t) => limitarTexto(t.trim(), 100))
        .slice(0, 30)
    : [];

  return sanitizarParaFirestore({
    id,
    ownerUid,
    codigoId,
    artigoId,
    ...(typeof anotacao.blocoId === 'string' && anotacao.blocoId.trim()
      ? { blocoId: limitarTexto(anotacao.blocoId.trim(), 128) }
      : {}),
    ...(typeof anotacao.grifoId === 'string' && anotacao.grifoId.trim()
      ? { grifoId: limitarTexto(anotacao.grifoId.trim(), 128) }
      : {}),
    ...(typeof anotacao.inicio === 'number' ? { inicio: numeroFinito(anotacao.inicio, 0) } : {}),
    ...(typeof anotacao.fim === 'number' ? { fim: numeroFinito(anotacao.fim, 0) } : {}),
    ...(typeof anotacao.trechoSelecionado === 'string'
      ? { trechoSelecionado: limitarTexto(anotacao.trechoSelecionado, 20000) }
      : {}),
    conteudoHtml: limitarTexto(sanitizarHtmlSeguro(anotacao.conteudoHtml || ''), 100000),
    conteudoTexto: limitarTexto(anotacao.conteudoTexto || '', 80000),
    ...(typeof anotacao.jurisprudencia === 'string'
      ? { jurisprudencia: limitarTexto(anotacao.jurisprudencia, 20000) }
      : {}),
    tags,
    ...(typeof anotacao.corId === 'string' && anotacao.corId.trim()
      ? { corId: limitarTexto(anotacao.corId.trim(), 80) }
      : {}),
    criadoEm: numeroFinito(anotacao.criadoEm, Date.now()),
    atualizadoEm: numeroFinito(anotacao.atualizadoEm, Date.now()),
  });
}

export function prepararTagNuvem(
  tag: Tag,
  ownerUid: string
): Record<string, unknown> | null {
  const id = garantirIdSeguro(tag.id);
  const nome = typeof tag.nome === 'string' ? tag.nome.trim() : '';
  if (!id || !nome) return null;

  const corLimpa =
    typeof tag.cor === 'string' && tag.cor.trim().length >= 4
      ? limitarTexto(tag.cor.trim(), 30)
      : undefined;

  return sanitizarParaFirestore({
    id,
    ownerUid,
    nome: limitarTexto(nome, 100),
    ...(corLimpa ? { cor: corLimpa } : {}),
    criadoEm: numeroFinito(tag.criadoEm, Date.now()),
    ...(typeof tag.atualizadoEm === 'number'
      ? { atualizadoEm: numeroFinito(tag.atualizadoEm, Date.now()) }
      : {}),
  });
}

export function prepararColecaoNuvem(
  col: Colecao,
  ownerUid: string
): Record<string, unknown> | null {
  const id = garantirIdSeguro(col.id);
  const nome = typeof col.nome === 'string' ? col.nome.trim() : '';
  if (!id || !nome) return null;

  const limparListaIds = (lista: unknown): string[] =>
    Array.isArray(lista)
      ? Array.from(
          new Set(
            lista
              .map((itemId) => garantirIdSeguro(itemId))
              .filter((itemId): itemId is string => Boolean(itemId))
          )
        ).slice(0, 2000)
      : [];

  const artigoIds = limparListaIds(col.artigoIds);
  const grifoIds = Array.isArray(col.grifoIds) ? limparListaIds(col.grifoIds) : undefined;
  const anotacaoIds = Array.isArray(col.anotacaoIds)
    ? limparListaIds(col.anotacaoIds)
    : undefined;

  const corLimpa =
    typeof col.cor === 'string' && col.cor.trim().length >= 4
      ? limitarTexto(col.cor.trim(), 30)
      : undefined;

  const notasLivres = Array.isArray(col.notasLivres)
    ? col.notasLivres
        .slice(0, 200)
        .map((nota) => {
          if (!nota || typeof nota !== 'object') return null;
          const notaId = garantirIdSeguro(nota.id);
          if (!notaId) return null;
          const artId = garantirIdSeguro(nota.artigoId);
          const codId = garantirIdSeguro(nota.codigoId);
          return sanitizarParaFirestore({
            id: notaId,
            titulo: limitarTexto((nota.titulo || 'Nota').trim() || 'Nota', 200),
            conteudoHtml: limitarTexto(sanitizarHtmlSeguro(nota.conteudoHtml || ''), 15000),
            conteudoTexto: limitarTexto(nota.conteudoTexto || '', 15000),
            ...(typeof nota.jurisprudencia === 'string' && nota.jurisprudencia.trim()
              ? { jurisprudencia: limitarTexto(nota.jurisprudencia.trim(), 4000) }
              : {}),
            ...(artId ? { artigoId: artId } : {}),
            ...(codId ? { codigoId: codId } : {}),
            ...(typeof nota.corId === 'string' && nota.corId.trim()
              ? { corId: limitarTexto(nota.corId.trim(), 80) }
              : {}),
            criadoEm: numeroFinito(nota.criadoEm, Date.now()),
            atualizadoEm: numeroFinito(nota.atualizadoEm, Date.now()),
          });
        })
        .filter((n): n is NonNullable<typeof n> => Boolean(n))
    : undefined;

  return sanitizarParaFirestore({
    id,
    ownerUid,
    nome: limitarTexto(nome, 200),
    ...(typeof col.descricao === 'string' && col.descricao.trim()
      ? { descricao: limitarTexto(col.descricao, 2000) }
      : {}),
    ...(corLimpa ? { cor: corLimpa } : {}),
    ...(Array.isArray(col.tags)
      ? {
          tags: Array.from(
            new Set(
              col.tags
                .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
                .map((t) => limitarTexto(t.trim(), 100))
            )
          ).slice(0, 5),
        }
      : {}),
    artigoIds,
    ...(grifoIds ? { grifoIds } : {}),
    ...(anotacaoIds ? { anotacaoIds } : {}),
    ...(notasLivres ? { notasLivres } : {}),
    ...(typeof col.incluirTodasMarcacoesDosArtigos === 'boolean'
      ? { incluirTodasMarcacoesDosArtigos: col.incluirTodasMarcacoesDosArtigos }
      : {}),
    criadoEm: numeroFinito(col.criadoEm, Date.now()),
    atualizadoEm: numeroFinito(col.atualizadoEm, Date.now()),
  });
}

export function prepararProgressoNuvem(
  prog: Progresso,
  ownerUid: string
): Record<string, unknown> | null {
  const id = garantirIdSeguro(prog.id);
  const artigoId = garantirIdSeguro(prog.artigoId);
  const codigoId = garantirIdSeguro(prog.codigoId);
  if (!id || !artigoId || !codigoId) return null;

  const statusValido =
    prog.status === 'nao_estudado' ||
    prog.status === 'estudado' ||
    prog.status === 'revisar' ||
    prog.status === 'dominado'
      ? prog.status
      : 'nao_estudado';

  return sanitizarParaFirestore({
    id,
    ownerUid,
    artigoId,
    codigoId,
    status: statusValido,
    repeticoes: Math.max(0, Math.min(100, Math.round(numeroFinito(prog.repeticoes, 0)))),
    ...(typeof prog.proximaRevisaoEm === 'number'
      ? { proximaRevisaoEm: numeroFinito(prog.proximaRevisaoEm, Date.now()) }
      : {}),
    ...(typeof prog.ultimaRevisaoEm === 'number'
      ? { ultimaRevisaoEm: numeroFinito(prog.ultimaRevisaoEm, Date.now()) }
      : {}),
    acessadoEm: numeroFinito(prog.acessadoEm, Date.now()),
  });
}

export function prepararMapaMentalNuvem(
  mapa: MapaMental,
  ownerUid: string
): Record<string, unknown> | null {
  const id = garantirIdSeguro(mapa.id);
  if (!id) return null;

  const codigoId = garantirIdSeguro(mapa.codigoId);
  const nos: NoMapaMental[] = Array.isArray(mapa.nos) ? mapa.nos.slice(0, 500) : [];
  const conexoes: ConexaoMapaMental[] = Array.isArray(mapa.conexoes)
    ? mapa.conexoes.slice(0, 1000)
    : [];

  return sanitizarParaFirestore({
    id,
    ownerUid,
    titulo: limitarTexto((mapa.titulo || 'Mapa Mental').trim() || 'Mapa Mental', 240),
    ...(typeof mapa.descricao === 'string' && mapa.descricao.length > 0
      ? { descricao: limitarTexto(mapa.descricao, 2000) }
      : {}),
    ...(codigoId ? { codigoId } : {}),
    ...(Array.isArray(mapa.tags)
      ? {
          tags: Array.from(
            new Set(
              mapa.tags
                .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
                .map((t) => limitarTexto(t.trim(), 100))
            )
          ).slice(0, 5),
        }
      : {}),
    nos,
    conexoes,
    ...(mapa.viewport && typeof mapa.viewport === 'object'
      ? {
          viewport: {
            x: numeroFinito(mapa.viewport.x, 0),
            y: numeroFinito(mapa.viewport.y, 0),
            zoom: numeroFinito(mapa.viewport.zoom, 1),
          },
        }
      : {}),
    criadoEm: numeroFinito(mapa.criadoEm, Date.now()),
    atualizadoEm: numeroFinito(mapa.atualizadoEm, Date.now()),
  });
}

function prepararRegistroPorColecao(
  colecao: ColecaoNuvemNome,
  registro: unknown,
  ownerUid: string
): Record<string, unknown> | null {
  switch (colecao) {
    case 'appConfig':
      return prepararAppConfigNuvem(registro as ConfiguracaoUsuario, ownerUid);
    case 'pastas':
      return prepararPastaNuvem(registro as Pasta, ownerUid);
    case 'codigos':
      return prepararCodigoNuvem(registro as Codigo, ownerUid);
    case 'artigos':
      return prepararArtigoNuvem(registro as Artigo, ownerUid);
    case 'grifos':
      return prepararGrifoNuvem(registro as Grifo, ownerUid);
    case 'anotacoes':
      return prepararAnotacaoNuvem(registro as Anotacao, ownerUid);
    case 'tags':
      return prepararTagNuvem(registro as Tag, ownerUid);
    case 'colecoes':
      return prepararColecaoNuvem(registro as Colecao, ownerUid);
    case 'progressos':
      return prepararProgressoNuvem(registro as Progresso, ownerUid);
    case 'mapasMentais':
      return prepararMapaMentalNuvem(registro as MapaMental, ownerUid);
  }
}

function deserializarRegistroRemoto(
  colecao: ColecaoNuvemNome,
  raw: Record<string, unknown>
): Record<string, unknown> {
  const { ownerUid: _ownerUid, createdAt: _createdAt, updatedAt: _updatedAt, ...resto } = raw;
  if (colecao === 'pastas') {
    return {
      ...resto,
      parentId: typeof resto.parentId === 'string' && resto.parentId ? resto.parentId : null,
    };
  }
  if (colecao === 'appConfig') {
    const cfg = resto as Partial<ConfiguracaoUsuario>;
    return {
      ...CONFIGURACAO_PADRAO,
      ...cfg,
      id: 'default',
      preferencias: {
        ...CONFIGURACAO_PADRAO.preferencias,
        ...(cfg.preferencias || {}),
        familiaFonte: 'sans',
        tamanhoFonte: normalizarTamanhoFonteLeitor(cfg.preferencias?.tamanhoFonte),
        escalaFonteInterface: normalizarEscalaFonteInterface(
          cfg.preferencias?.escalaFonteInterface
        ),
      },
    };
  }
  if (colecao === 'codigos') {
    return {
      hifenizacaoVersao: 3,
      ...resto,
    };
  }
  return resto;
}

// ---------- Estado interno do motor de sincronização ----------

interface MutacaoPendente {
  colecao: ColecaoNuvemNome;
  id: string;
  op: 'upsert' | 'delete';
  data?: unknown;
}

let activeUid: string | null = null;
let silenciarHooks = false;
let hooksInstalados = false;
let unsubProfileSnapshot: Unsubscribe | null = null;
let onHydratedCallback: (() => Promise<void> | void) | null = null;
let debounceTimer: ReturnType<typeof setTimeout> | null = null;
let flushEmAndamento: Promise<void> | null = null;
let revisoesLocais: RevisoesSinc = { studyRev: 0, contentRev: 0 };
let revisoesEmVoo: RevisoesSinc | null = null;
let pullPendentePosFlush = false;

const filaMutacoes = new Map<string, MutacaoPendente>();
const remoteCreatedAtMap = new Map<string, Timestamp>();
const remoteCreatedInSessionPendingTs = new Set<string>();

function chaveDoc(uid: string, colecao: ColecaoNuvemNome, id: string): string {
  return `${uid}:${colecao}:${id}`;
}

function obterOuGerarDeviceId(): string {
  if (typeof window === 'undefined') return 'device_ssr';
  try {
    const existente = localStorage.getItem(CHAVE_DEVICE_ID);
    if (existente && REGEX_ID_VALIDO.test(existente)) return existente;
    const novo =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? `dev_${crypto.randomUUID()}`
        : `dev_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
    localStorage.setItem(CHAVE_DEVICE_ID, novo);
    return novo;
  } catch {
    return `dev_${Date.now()}`;
  }
}

function lerUltimoUidLocal(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return localStorage.getItem(CHAVE_ULTIMO_UID);
  } catch {
    return null;
  }
}

function salvarUltimoUidLocal(uid: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (uid) localStorage.setItem(CHAVE_ULTIMO_UID, uid);
    else localStorage.removeItem(CHAVE_ULTIMO_UID);
  } catch {
    // noop
  }
}

function lerRevisoesLocais(uid: string): RevisoesSinc {
  if (typeof window === 'undefined') return { studyRev: 0, contentRev: 0 };
  try {
    const raw = localStorage.getItem(`${CHAVE_REVS_PREFIXO}${uid}`);
    if (!raw) return { studyRev: 0, contentRev: 0 };
    const parsed = JSON.parse(raw) as Partial<RevisoesSinc>;
    return {
      studyRev: typeof parsed.studyRev === 'number' ? Math.max(0, parsed.studyRev) : 0,
      contentRev: typeof parsed.contentRev === 'number' ? Math.max(0, parsed.contentRev) : 0,
    };
  } catch {
    return { studyRev: 0, contentRev: 0 };
  }
}

function salvarRevisoesLocais(uid: string, revs: RevisoesSinc): void {
  revisoesLocais = { ...revs };
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(`${CHAVE_REVS_PREFIXO}${uid}`, JSON.stringify(revs));
  } catch {
    // noop
  }
}

function obterTabelaDexie(colecao: ColecaoNuvemNome) {
  switch (colecao) {
    case 'appConfig':
      return db.configuracoes;
    case 'pastas':
      return db.pastas;
    case 'codigos':
      return db.codigos;
    case 'artigos':
      return db.artigos;
    case 'grifos':
      return db.grifos;
    case 'anotacoes':
      return db.anotacoes;
    case 'tags':
      return db.tags;
    case 'colecoes':
      return db.colecoes;
    case 'progressos':
      return db.progressos;
    case 'mapasMentais':
      return db.mapasMentais;
  }
}

export async function executarSemHooksNuvem<T>(fn: () => Promise<T>): Promise<T> {
  silenciarHooks = true;
  try {
    return await fn();
  } finally {
    silenciarHooks = false;
  }
}

function enfileirarMutacao(mut: MutacaoPendente): void {
  if (!activeUid || silenciarHooks) return;
  const idValido = garantirIdSeguro(mut.id);
  if (!idValido) return;
  filaMutacoes.set(`${mut.colecao}:${idValido}`, { ...mut, id: idValido });
  agendarFlush();
}

function agendarFlush(): void {
  if (!activeUid) return;
  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    debounceTimer = null;
    void forcarSincronizacaoPendente();
  }, DEBOUNCE_PUSH_MS);
}

function registrarHooksDexie(): void {
  if (hooksInstalados) return;
  hooksInstalados = true;

  const associarTabela = (colecao: ColecaoNuvemNome) => {
    const tabela = obterTabelaDexie(colecao);

    tabela.hook('creating', function (primKey, obj, transaction) {
      if (silenciarHooks || !activeUid) return;
      const snapshotObj = { ...(obj as object), id: String(primKey) };
      transaction.on('complete', () => {
        enfileirarMutacao({
          colecao,
          id: String(primKey),
          op: 'upsert',
          data: snapshotObj,
        });
      });
    });

    tabela.hook('updating', function (modifications, primKey, obj, transaction) {
      if (silenciarHooks || !activeUid) return;
      const combinado = {
        ...(obj as unknown as Record<string, unknown>),
        ...(modifications as unknown as Record<string, unknown>),
        id: String(primKey),
      };
      transaction.on('complete', () => {
        enfileirarMutacao({
          colecao,
          id: String(primKey),
          op: 'upsert',
          data: combinado,
        });
      });
    });

    tabela.hook('deleting', function (primKey, _obj, transaction) {
      if (silenciarHooks || !activeUid) return;
      const idStr = String(primKey);
      transaction.on('complete', () => {
        enfileirarMutacao({
          colecao,
          id: idStr,
          op: 'delete',
        });
      });
    });
  };

  for (const col of TODAS_COLECOES) {
    associarTabela(col);
  }

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden' && filaMutacoes.size > 0 && activeUid) {
        void forcarSincronizacaoPendente();
      }
    });
  }
}

async function resolverCreatedAtParaEscrita(
  uid: string,
  colecao: ColecaoNuvemNome,
  id: string
): Promise<Timestamp | ReturnType<typeof serverTimestamp>> {
  const key = chaveDoc(uid, colecao, id);
  const emCache = remoteCreatedAtMap.get(key);
  if (emCache) return emCache;

  const precisaConsultar =
    remoteCreatedInSessionPendingTs.has(key) ||
    COLECOES_ID_DETERMINISTICO.has(colecao);

  if (!precisaConsultar) {
    return serverTimestamp();
  }

  const path = `users/${uid}/${colecao}/${id}`;
  try {
    const snap = await getDoc(doc(firestoreDb, 'users', uid, colecao, id));
    if (snap.exists()) {
      const data = snap.data() as Record<string, unknown> | undefined;
      if (data?.createdAt) {
        remoteCreatedAtMap.set(key, data.createdAt as Timestamp);
        remoteCreatedInSessionPendingTs.delete(key);
        return data.createdAt as Timestamp;
      }
    }
    remoteCreatedInSessionPendingTs.delete(key);
    return serverTimestamp();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

async function enviarLoteMutacoes(
  uid: string,
  itens: MutacaoPendente[],
  opcoes?: { incrementarRevisao?: boolean }
): Promise<void> {
  if (itens.length === 0) return;

  let tocouEstudo = false;
  let tocouConteudo = false;

  const preparados: Array<{
    mut: MutacaoPendente;
    payload?: Record<string, unknown>;
  }> = [];

  for (const mut of itens) {
    if (COLECOES_CONTEUDO.includes(mut.colecao)) tocouConteudo = true;
    else tocouEstudo = true;

    if (mut.op === 'upsert') {
      const payload = prepararRegistroPorColecao(mut.colecao, mut.data, uid);
      if (!payload) continue;
      preparados.push({ mut, payload });
    } else {
      preparados.push({ mut });
    }
  }

  if (preparados.length === 0) return;

  const deviceId = obterOuGerarDeviceId();
  let novoStudyRev = revisoesLocais.studyRev;
  let novoContentRev = revisoesLocais.contentRev;

  if (opcoes?.incrementarRevisao !== false) {
    if (tocouEstudo) novoStudyRev += 1;
    if (tocouConteudo) novoContentRev += 1;
  }

  const revisoesAnteriores = { ...revisoesLocais };
  revisoesEmVoo = {
    studyRev: novoStudyRev,
    contentRev: novoContentRev,
  };
  salvarRevisoesLocais(uid, revisoesEmVoo);

  try {
    for (let i = 0; i < preparados.length; i += MAX_OPS_POR_LOTE) {
      const fatia = preparados.slice(i, i + MAX_OPS_POR_LOTE);
      const ehUltimaFatia = i + MAX_OPS_POR_LOTE >= preparados.length;
      const batch = writeBatch(firestoreDb);

      for (const item of fatia) {
        const ref = doc(firestoreDb, 'users', uid, item.mut.colecao, item.mut.id);
        const key = chaveDoc(uid, item.mut.colecao, item.mut.id);

        if (item.mut.op === 'delete') {
          batch.delete(ref);
          remoteCreatedAtMap.delete(key);
          remoteCreatedInSessionPendingTs.delete(key);
        } else if (item.payload) {
          const createdAtVal = await resolverCreatedAtParaEscrita(
            uid,
            item.mut.colecao,
            item.mut.id
          );
          batch.set(ref, {
            ...item.payload,
            createdAt: createdAtVal,
            updatedAt: serverTimestamp(),
          });
          if (!remoteCreatedAtMap.has(key)) {
            remoteCreatedInSessionPendingTs.add(key);
          }
        }
      }

      if (ehUltimaFatia && (tocouEstudo || tocouConteudo)) {
        const userRef = doc(firestoreDb, 'users', uid);
        batch.update(userRef, {
          ...(tocouEstudo ? { syncStudyRev: novoStudyRev } : {}),
          ...(tocouConteudo ? { syncContentRev: novoContentRev } : {}),
          syncDeviceId: deviceId,
          updatedAt: serverTimestamp(),
        });
      }

      const batchPath = `users/${uid}/batch`;
      try {
        await batch.commit();
      } catch (error) {
        // Fallback: se falhou porque algum documento já existia remotamente sem cache local de createdAt
        let recuperado = false;
        try {
          for (const item of fatia) {
            if (item.mut.op === 'upsert') {
              const key = chaveDoc(uid, item.mut.colecao, item.mut.id);
              if (!remoteCreatedAtMap.has(key)) {
                const snap = await getDoc(
                  doc(firestoreDb, 'users', uid, item.mut.colecao, item.mut.id)
                );
                const d = snap.data() as Record<string, unknown> | undefined;
                if (snap.exists() && d?.createdAt) {
                  remoteCreatedAtMap.set(key, d.createdAt as Timestamp);
                  remoteCreatedInSessionPendingTs.delete(key);
                  recuperado = true;
                }
              }
            }
          }
          if (recuperado) {
            const retryBatch = writeBatch(firestoreDb);
            for (const item of fatia) {
              const ref = doc(firestoreDb, 'users', uid, item.mut.colecao, item.mut.id);
              const key = chaveDoc(uid, item.mut.colecao, item.mut.id);
              if (item.mut.op === 'delete') {
                retryBatch.delete(ref);
              } else if (item.payload) {
                const createdAtVal = remoteCreatedAtMap.get(key) ?? serverTimestamp();
                retryBatch.set(ref, {
                  ...item.payload,
                  createdAt: createdAtVal,
                  updatedAt: serverTimestamp(),
                });
              }
            }
            if (ehUltimaFatia && (tocouEstudo || tocouConteudo)) {
              retryBatch.update(doc(firestoreDb, 'users', uid), {
                ...(tocouEstudo ? { syncStudyRev: novoStudyRev } : {}),
                ...(tocouConteudo ? { syncContentRev: novoContentRev } : {}),
                syncDeviceId: deviceId,
                updatedAt: serverTimestamp(),
              });
            }
            await retryBatch.commit();
          } else {
            handleFirestoreError(error, OperationType.WRITE, batchPath);
          }
        } catch (retryError) {
          handleFirestoreError(retryError, OperationType.WRITE, batchPath);
        }
      }
    }
  } catch (err) {
    salvarRevisoesLocais(uid, revisoesAnteriores);
    throw err;
  } finally {
    revisoesEmVoo = null;
  }
}

export async function forcarSincronizacaoPendente(): Promise<void> {
  if (!activeUid) return;
  if (debounceTimer) {
    clearTimeout(debounceTimer);
    debounceTimer = null;
  }
  if (flushEmAndamento) {
    await flushEmAndamento;
    if (filaMutacoes.size === 0) return;
  }

  const uid = activeUid;
  const itens = Array.from(filaMutacoes.values());
  if (itens.length === 0) return;
  filaMutacoes.clear();

  flushEmAndamento = (async () => {
    try {
      await enviarLoteMutacoes(uid, itens);
    } catch (err) {
      // Re-enfileira itens que não foram sobrescritos durante a falha
      for (const item of itens) {
        const key = `${item.colecao}:${item.id}`;
        if (!filaMutacoes.has(key)) {
          filaMutacoes.set(key, item);
        }
      }
      throw err;
    } finally {
      flushEmAndamento = null;
      if (filaMutacoes.size > 0 && activeUid === uid && !debounceTimer) {
        agendarFlush();
      } else if (filaMutacoes.size === 0 && pullPendentePosFlush && activeUid === uid) {
        pullPendentePosFlush = false;
        void (async () => {
          try {
            const snap = await getDoc(doc(firestoreDb, 'users', uid));
            if (!snap.exists() || activeUid !== uid) return;
            const data = snap.data() as Record<string, unknown>;
            const remoteStudyRev =
              typeof data.syncStudyRev === 'number' ? Math.max(0, Math.floor(data.syncStudyRev)) : 0;
            const remoteContentRev =
              typeof data.syncContentRev === 'number' ? Math.max(0, Math.floor(data.syncContentRev)) : 0;
            const cols: ColecaoNuvemNome[] = [];
            if (remoteStudyRev > revisoesLocais.studyRev) cols.push(...COLECOES_ESTUDO);
            if (remoteContentRev > revisoesLocais.contentRev) cols.push(...COLECOES_CONTEUDO);
            if (cols.length > 0 && filaMutacoes.size === 0 && !flushEmAndamento) {
              await puxarColecoesParaDexie(uid, cols);
              salvarRevisoesLocais(uid, {
                studyRev: Math.max(revisoesLocais.studyRev, remoteStudyRev),
                contentRev: Math.max(revisoesLocais.contentRev, remoteContentRev),
              });
              await onHydratedCallback?.();
            }
          } catch (err) {
            console.warn('Falha ao processar atualização remota adiada:', err);
          }
        })();
      }
    }
  })();

  return flushEmAndamento;
}

async function limparBancoLocalCompleto(): Promise<void> {
  await executarSemHooksNuvem(async () => {
    await db.transaction(
      'rw',
      [
        db.pastas,
        db.codigos,
        db.artigos,
        db.grifos,
        db.anotacoes,
        db.tags,
        db.colecoes,
        db.progressos,
        db.mapasMentais,
        db.configuracoes,
      ],
      async () => {
        await Promise.all([
          db.pastas.clear(),
          db.codigos.clear(),
          db.artigos.clear(),
          db.grifos.clear(),
          db.anotacoes.clear(),
          db.tags.clear(),
          db.colecoes.clear(),
          db.progressos.clear(),
          db.mapasMentais.clear(),
          db.configuracoes.clear(),
        ]);
      }
    );
  });
}

async function usuarioLocalPossuiDados(): Promise<boolean> {
  const [
    codigos,
    artigos,
    grifos,
    anotacoes,
    tags,
    colecoes,
    progressos,
    mapas,
    pastas,
  ] = await Promise.all([
    db.codigos.count(),
    db.artigos.count(),
    db.grifos.count(),
    db.anotacoes.count(),
    db.tags.count(),
    db.colecoes.count(),
    db.progressos.count(),
    db.mapasMentais.count(),
    db.pastas.toArray(),
  ]);

  const pastasPersonalizadas = pastas.some((p) => !p.fixa);
  return (
    codigos > 0 ||
    artigos > 0 ||
    grifos > 0 ||
    anotacoes > 0 ||
    tags > 0 ||
    colecoes > 0 ||
    progressos > 0 ||
    mapas > 0 ||
    pastasPersonalizadas
  );
}

async function baixarColecaoRemota(
  uid: string,
  colecao: ColecaoNuvemNome
): Promise<Array<Record<string, unknown>>> {
  const colPath = `users/${uid}/${colecao}`;
  try {
    const q = query(
      collection(firestoreDb, 'users', uid, colecao),
      where('ownerUid', '==', uid)
    );
    const snap = await getDocs(q);
    const saida: Array<Record<string, unknown>> = [];
    snap.forEach((d) => {
      const dados = d.data() as Record<string, unknown>;
      if (dados.createdAt) {
        remoteCreatedAtMap.set(chaveDoc(uid, colecao, d.id), dados.createdAt as Timestamp);
        remoteCreatedInSessionPendingTs.delete(chaveDoc(uid, colecao, d.id));
      }
      saida.push(deserializarRegistroRemoto(colecao, { ...dados, id: d.id }));
    });
    return saida;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, colPath);
  }
}

async function puxarColecoesParaDexie(
  uid: string,
  colecoes: readonly ColecaoNuvemNome[]
): Promise<void> {
  if (colecoes.length === 0) return;

  const cfgLocalAntes = colecoes.includes('appConfig')
    ? await db.configuracoes.get('default')
    : undefined;

  const resultados = await Promise.all(
    colecoes.map(async (col) => ({
      colecao: col,
      registros: await baixarColecaoRemota(uid, col),
    }))
  );

  await executarSemHooksNuvem(async () => {
    const tabelas = colecoes.map((c) => obterTabelaDexie(c));
    await db.transaction('rw', tabelas, async () => {
      for (const { colecao, registros } of resultados) {
        const tabela = obterTabelaDexie(colecao);
        await tabela.clear();
        if (registros.length > 0) {
          const registrosFinais =
            colecao === 'appConfig' && cfgLocalAntes
              ? registros.map((reg) => {
                  const cfgRemoto = reg as unknown as ConfiguracaoUsuario;
                  return {
                    ...cfgRemoto,
                    preferencias: {
                      ...cfgRemoto.preferencias,
                      sidebarPrincipalRecolhida:
                        cfgLocalAntes.preferencias.sidebarPrincipalRecolhida,
                      sidebarPrincipalLargura:
                        cfgLocalAntes.preferencias.sidebarPrincipalLargura,
                      sidebarLeitorAberta: cfgLocalAntes.preferencias.sidebarLeitorAberta,
                      sidebarLeitorLargura: cfgLocalAntes.preferencias.sidebarLeitorLargura,
                      painelNotasAberto: cfgLocalAntes.preferencias.painelNotasAberto,
                      painelNotasLargura: cfgLocalAntes.preferencias.painelNotasLargura,
                      modoFocoTotal: cfgLocalAntes.preferencias.modoFocoTotal,
                    },
                  };
                })
              : registros;
          // @ts-expect-error Union of Dexie tables shares bulkPut shape
          await tabela.bulkPut(registrosFinais);
        }
      }
    });
    await garantirPastasRaiz();
    await garantirConfiguracaoInicial();
  });
}

async function enviarTudoLocalParaNuvem(uid: string): Promise<void> {
  await executarSemHooksNuvem(async () => {
    await garantirPastasRaiz();
    await garantirConfiguracaoInicial();
  });

  const mutacoes: MutacaoPendente[] = [];
  for (const col of TODAS_COLECOES) {
    const tabela = obterTabelaDexie(col);
    const todos = (await tabela.toArray()) as Array<{ id: string }>;
    for (const reg of todos) {
      const id = garantirIdSeguro(reg.id);
      if (!id) continue;
      mutacoes.push({
        colecao: col,
        id,
        op: 'upsert',
        data: reg,
      });
    }
  }

  if (mutacoes.length > 0) {
    await enviarLoteMutacoes(uid, mutacoes, { incrementarRevisao: true });
  }
}

async function colecaoRemotaTemAlgumDoc(
  uid: string,
  colecao: ColecaoNuvemNome
): Promise<boolean> {
  const colPath = `users/${uid}/${colecao}`;
  try {
    const q = query(
      collection(firestoreDb, 'users', uid, colecao),
      where('ownerUid', '==', uid),
      limit(1)
    );
    const snap = await getDocs(q);
    return !snap.empty;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, colPath);
  }
}

async function verificarRemotoTemDados(
  uid: string,
  remoteRevs: RevisoesSinc
): Promise<boolean> {
  if (remoteRevs.studyRev > 0 || remoteRevs.contentRev > 0) {
    return true;
  }
  // Checagem leve (apenas 1 documento por coleção) caso o perfil ainda não tenha revisões registradas
  const resultados = await Promise.all([
    colecaoRemotaTemAlgumDoc(uid, 'codigos'),
    colecaoRemotaTemAlgumDoc(uid, 'pastas'),
    colecaoRemotaTemAlgumDoc(uid, 'mapasMentais'),
    colecaoRemotaTemAlgumDoc(uid, 'appConfig'),
  ]);
  return resultados.some(Boolean);
}

function anexarListenerTempoReal(uid: string): void {
  if (unsubProfileSnapshot) {
    unsubProfileSnapshot();
    unsubProfileSnapshot = null;
  }

  const ref = doc(firestoreDb, 'users', uid);
  const deviceId = obterOuGerarDeviceId();
  let primeiroSnapshot = true;

  unsubProfileSnapshot = onSnapshot(
    ref,
    (snap) => {
      if (primeiroSnapshot) {
        primeiroSnapshot = false;
        return;
      }
      if (!snap.exists() || activeUid !== uid) return;
      const data = snap.data() as Record<string, unknown>;
      const remoteStudyRev =
        typeof data.syncStudyRev === 'number' ? Math.max(0, Math.floor(data.syncStudyRev)) : 0;
      const remoteContentRev =
        typeof data.syncContentRev === 'number' ? Math.max(0, Math.floor(data.syncContentRev)) : 0;
      const remoteDeviceId =
        typeof data.syncDeviceId === 'string' ? data.syncDeviceId : '';

      const knownLocalRevs: RevisoesSinc = {
        studyRev: Math.max(revisoesLocais.studyRev, revisoesEmVoo?.studyRev ?? 0),
        contentRev: Math.max(revisoesLocais.contentRev, revisoesEmVoo?.contentRev ?? 0),
      };

      const decisao = deveProcessarSnapshotRemoto({
        snapHasPendingWrites: snap.metadata.hasPendingWrites,
        remoteDeviceId,
        localDeviceId: deviceId,
        remoteRevs: { studyRev: remoteStudyRev, contentRev: remoteContentRev },
        knownLocalRevs,
        hasLocalPendingWork:
          filaMutacoes.size > 0 || flushEmAndamento !== null || debounceTimer !== null,
      });

      if (decisao.adiarPosFlush) {
        pullPendentePosFlush = true;
        return;
      }
      if (!decisao.processar) return;

      const colecoesParaPuxar: ColecaoNuvemNome[] = [];
      if (decisao.pullStudy) {
        colecoesParaPuxar.push(...COLECOES_ESTUDO);
      }
      if (decisao.pullContent) {
        colecoesParaPuxar.push(...COLECOES_CONTEUDO);
      }

      if (colecoesParaPuxar.length === 0) return;

      void (async () => {
        try {
          await puxarColecoesParaDexie(uid, colecoesParaPuxar);
          salvarRevisoesLocais(uid, {
            studyRev: Math.max(revisoesLocais.studyRev, remoteStudyRev),
            contentRev: Math.max(revisoesLocais.contentRev, remoteContentRev),
          });
          await onHydratedCallback?.();
        } catch (err) {
          console.warn('Falha ao atualizar dados remotos em tempo real:', err);
        }
      })();
    },
    (error) => {
      console.warn('Listener de sincronização em tempo real falhou:', error);
    }
  );
}

let initEmAndamento: { uid: string; promise: Promise<void> } | null = null;

export async function inicializarSincronizacaoConta(
  user: User,
  opcoes?: {
    remoteRevs?: RevisoesSinc;
    onHydrated?: () => Promise<void> | void;
  }
): Promise<void> {
  if (!user.emailVerified) return;

  if (initEmAndamento && initEmAndamento.uid === user.uid) {
    return initEmAndamento.promise;
  }
  if (initEmAndamento && initEmAndamento.uid !== user.uid) {
    try {
      await initEmAndamento.promise;
    } catch {
      // ignora erro de inicialização anterior de outro usuário
    }
  }

  const exec = (async () => {
    registrarHooksDexie();
    onHydratedCallback = opcoes?.onHydrated || onHydratedCallback;

    if (activeUid && activeUid !== user.uid) {
      await desconectarSincronizacaoConta({ limparDadosLocais: false });
    }

    const uid = user.uid;
    activeUid = uid;
    const lastLocalUid = lerUltimoUidLocal();
    const localRevs = lerRevisoesLocais(uid);
    revisoesLocais = { ...localRevs };

    const remoteRevs: RevisoesSinc = opcoes?.remoteRevs ?? { studyRev: 0, contentRev: 0 };
    const localHasUserData = await usuarioLocalPossuiDados();
    const remoteHasAnyData = await verificarRemotoTemDados(uid, remoteRevs);

    const plano = decidirEstrategiaSincronizacaoInicial({
      uid,
      lastLocalUid,
      localRevs,
      remoteRevs,
      localHasUserData,
      remoteHasAnyData,
    });

    if (plano.estrategia === 'limpar_e_baixar_tudo') {
      await limparBancoLocalCompleto();
      await puxarColecoesParaDexie(uid, TODAS_COLECOES);
      salvarRevisoesLocais(uid, remoteRevs);
      salvarUltimoUidLocal(uid);
      await onHydratedCallback?.();
    } else if (plano.estrategia === 'baixar_desatualizado') {
      const cols: ColecaoNuvemNome[] = [];
      if (plano.pullStudy) cols.push(...COLECOES_ESTUDO);
      if (plano.pullContent) cols.push(...COLECOES_CONTEUDO);
      await puxarColecoesParaDexie(uid, cols);
      salvarRevisoesLocais(uid, remoteRevs);
      salvarUltimoUidLocal(uid);
      await onHydratedCallback?.();
    } else if (plano.estrategia === 'enviar_local_para_nuvem') {
      await enviarTudoLocalParaNuvem(uid);
      salvarUltimoUidLocal(uid);
    } else {
      salvarUltimoUidLocal(uid);
      // Garante que appConfig e pastas raiz estejam espelhadas mesmo em conta recém-criada
      if (!remoteHasAnyData) {
        await enviarTudoLocalParaNuvem(uid);
      }
    }

    anexarListenerTempoReal(uid);
  })();

  initEmAndamento = { uid: user.uid, promise: exec };
  try {
    await exec;
  } finally {
    if (initEmAndamento?.uid === user.uid) {
      initEmAndamento = null;
    }
  }
}

export async function desconectarSincronizacaoConta(opcoes?: {
  limparDadosLocais?: boolean;
}): Promise<void> {
  if (activeUid && filaMutacoes.size > 0) {
    try {
      await forcarSincronizacaoPendente();
    } catch (err) {
      console.warn('Não foi possível enviar alterações pendentes ao sair:', err);
    }
  }

  if (debounceTimer) {
    clearTimeout(debounceTimer);
    debounceTimer = null;
  }
  if (unsubProfileSnapshot) {
    unsubProfileSnapshot();
    unsubProfileSnapshot = null;
  }

  filaMutacoes.clear();
  remoteCreatedAtMap.clear();
  remoteCreatedInSessionPendingTs.clear();
  revisoesEmVoo = null;
  pullPendentePosFlush = false;
  activeUid = null;

  if (opcoes?.limparDadosLocais) {
    await limparBancoLocalCompleto();
    salvarUltimoUidLocal(null);
  }
}
