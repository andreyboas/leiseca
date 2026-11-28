import {
  Check,
  CheckCircle2,
  Download,
  ExternalLink,
  FileDiff,
  Landmark,
  MinusCircle,
  PlusCircle,
  RefreshCw,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { BookLoader } from '@/src/components/BookLoader';
import { db } from '@/src/db/database';
import {
  CATALOGO_SENADO_OFICIAL,
  type ItemCatalogoSenado,
} from '@/src/services/senadoCatalogo';
import {
  buscarNormasNoSenado,
  type ResultadoBuscaSenadoItem,
} from '@/src/services/senadoClient';
import {
  normalizarNumeroArtigoParaComparacao,
  parseDataParaTimestampOrdenacao,
} from '@/src/services/senadoDiff';
import {
  type StatusAtualizacaoSenado,
  useLeiSecaStore,
} from '@/src/store/useLeiSecaStore';
import type { RegistroAlteracaoSenado, TipoEventoLegislativo } from '@/src/types/domain';
import { sanitizarMensagemErroUi, sanitizarUrlSegura } from '@/src/utils/security';
import { formatarDataBR, formatarDataHoraBR } from '@/src/utils/studyHelpers';

type AbaPainelSenado =
  | 'constituicao_codigos'
  | 'estatutos'
  | 'buscar'
  | 'alteracoes';

function gerarSiglaBusca(item: ResultadoBuscaSenadoItem): string {
  const m = item.nome.match(/n[º°o]?\s*([\d.]+)/i);
  if (m) {
    if (/complementar/i.test(item.nome)) return `LC ${m[1]}`;
    if (/decreto-lei/i.test(item.nome)) return `DL ${m[1]}`;
    if (/emenda/i.test(item.nome)) return `EC ${m[1]}`;
    return `Lei ${m[1]}`;
  }
  return item.tipo?.slice(0, 8).toUpperCase() || 'LEI';
}

function formatarDataSenado(valor?: string | null): string {
  if (!valor) return '';
  const ts = Date.parse(valor);
  if (!Number.isNaN(ts)) {
    return formatarDataBR(ts);
  }
  return valor;
}

interface EventoHistoricoComCodigo {
  codigoId: string;
  codigoSigla: string;
  codigoNome: string;
  registro: RegistroAlteracaoSenado;
}

export const SenadoFederalSettingsPanel: React.FC = () => {
  const {
    configuracao,
    sincronizandoSenadoAuto,
    ultimoResumoSincSenado,
    atualizarPreferencias,
    importarNormasDoSenado,
    verificarAtualizacoesSenado,
    atualizarCodigoDoSenado,
    executarSincronizacaoAutomaticaSenado,
    abrirArtigoNoLeitor,
  } = useLeiSecaStore();

  const codigos = useLiveQuery(() => db.codigos.toArray(), []) || [];
  const atualizacaoAutomaticaAtiva =
    configuracao.preferencias.atualizacaoAutomaticaSenado !== false;

  const [aba, setAba] = useState<AbaPainelSenado>('constituicao_codigos');
  const [filtroLocal, setFiltroLocal] = useState('');
  const [selecionadosUrn, setSelecionadosUrn] = useState<Record<string, boolean>>({});

  const [processando, setProcessando] = useState(false);
  const [textoProgresso, setTextoProgresso] = useState('');
  const [verificandoAtualizacoes, setVerificandoAtualizacoes] = useState(false);
  const [mapaStatusAtualizacao, setMapaStatusAtualizacao] = useState<
    Record<string, StatusAtualizacaoSenado>
  >({});

  const [buscaQuery, setBuscaQuery] = useState('');
  const [buscandoSenado, setBuscandoSenado] = useState(false);
  const [resultadosBusca, setResultadosBusca] = useState<ResultadoBuscaSenadoItem[]>([]);
  const [erroBusca, setErroBusca] = useState<string | null>(null);
  const [resumoExecucao, setResumoExecucao] = useState<{
    importados: number;
    atualizados: number;
    semMudancas: number;
    falhas: Array<{ sigla: string; erro: string }>;
  } | null>(null);

  // Filtros do histórico de alterações (adições, revogações e alterações)
  const [filtroCodigoHistorico, setFiltroCodigoHistorico] = useState<string>('todos');
  const [filtroTipoEvento, setFiltroTipoEvento] = useState<'todos' | TipoEventoLegislativo>('todos');
  const [apenasNovidades, setApenasNovidades] = useState(false);
  const [buscaHistorico, setBuscaHistorico] = useState('');
  const [limiteHistorico, setLimiteHistorico] = useState(80);

  const codigosPorUrn = useMemo(() => {
    const map = new Map<string, (typeof codigos)[number]>();
    for (const c of codigos) {
      if (c.senadoUrn) {
        map.set(c.senadoUrn.toLowerCase(), c);
      }
    }
    return map;
  }, [codigos]);

  const codigosSenadoInstalados = useMemo(
    () => codigos.filter((c) => !!c.senadoUrn),
    [codigos]
  );

  const eventosHistorico = useMemo<EventoHistoricoComCodigo[]>(() => {
    const lista: EventoHistoricoComCodigo[] = [];
    for (const cod of codigosSenadoInstalados) {
      for (const reg of cod.historicoAlteracoesSenado || []) {
        lista.push({
          codigoId: cod.id,
          codigoSigla: cod.sigla,
          codigoNome: cod.nome,
          registro: reg,
        });
      }
    }
    lista.sort((a, b) => {
      if (!!a.registro.novoNaUltimaAtualizacao !== !!b.registro.novoNaUltimaAtualizacao) {
        return a.registro.novoNaUltimaAtualizacao ? -1 : 1;
      }
      const ta = parseDataParaTimestampOrdenacao(a.registro.dataEvento);
      const tb = parseDataParaTimestampOrdenacao(b.registro.dataEvento);
      if (ta !== tb) return tb - ta;
      return b.registro.detectadoEm - a.registro.detectadoEm;
    });
    return lista;
  }, [codigosSenadoInstalados]);

  const totalNovidadesHistorico = useMemo(
    () => eventosHistorico.filter((e) => e.registro.novoNaUltimaAtualizacao).length,
    [eventosHistorico]
  );

  const eventosFiltrados = useMemo(() => {
    const q = buscaHistorico.trim().toLowerCase();
    return eventosHistorico.filter((ev) => {
      if (filtroCodigoHistorico !== 'todos' && ev.codigoId !== filtroCodigoHistorico) {
        return false;
      }
      if (filtroTipoEvento !== 'todos' && ev.registro.tipo !== filtroTipoEvento) {
        return false;
      }
      if (apenasNovidades && !ev.registro.novoNaUltimaAtualizacao) {
        return false;
      }
      if (!q) return true;
      const alvo = [
        ev.codigoSigla,
        ev.codigoNome,
        ev.registro.dispositivo,
        ev.registro.artigoNumero,
        ev.registro.normaAlteradora || '',
        ev.registro.dataEvento || '',
        ev.registro.dataPublicacao || '',
        ev.registro.operacaoOriginal || '',
        ev.registro.nota || '',
        ev.registro.resumo || '',
      ]
        .join(' ')
        .toLowerCase();
      return alvo.includes(q);
    });
  }, [
    eventosHistorico,
    filtroCodigoHistorico,
    filtroTipoEvento,
    apenasNovidades,
    buscaHistorico,
  ]);

  const itensConstituicaoECodigos = useMemo(
    () =>
      CATALOGO_SENADO_OFICIAL.filter(
        (i) => i.categoria === 'constituicao' || i.categoria === 'codigos'
      ),
    []
  );

  const itensEstatutos = useMemo(
    () => CATALOGO_SENADO_OFICIAL.filter((i) => i.categoria === 'estatutos'),
    []
  );

  const listaAbaAtual = useMemo(() => {
    const base =
      aba === 'constituicao_codigos' ? itensConstituicaoECodigos : itensEstatutos;
    const q = filtroLocal.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (item) =>
        item.nome.toLowerCase().includes(q) ||
        item.sigla.toLowerCase().includes(q) ||
        item.normaResumo.toLowerCase().includes(q) ||
        item.descricao.toLowerCase().includes(q)
    );
  }, [aba, filtroLocal, itensConstituicaoECodigos, itensEstatutos]);

  const qtdSelecionados = useMemo(
    () => Object.values(selecionadosUrn).filter(Boolean).length,
    [selecionadosUrn]
  );

  const desatualizados = useMemo(
    () => Object.values(mapaStatusAtualizacao).filter((s) => s.temAtualizacao),
    [mapaStatusAtualizacao]
  );

  const alternarSelecao = (urn: string) => {
    setSelecionadosUrn((prev) => ({ ...prev, [urn]: !prev[urn] }));
  };

  const selecionarTodosDaAba = () => {
    const todosMarcados =
      listaAbaAtual.length > 0 &&
      listaAbaAtual.every((item) => !!selecionadosUrn[item.urn]);
    const proximo = { ...selecionadosUrn };
    for (const item of listaAbaAtual) {
      proximo[item.urn] = !todosMarcados;
    }
    setSelecionadosUrn(proximo);
  };

  const executarImportacaoLote = async (
    itens: Array<{ urn: string; nome: string; sigla: string }>,
    rotuloInicial: string
  ) => {
    if (itens.length === 0 || processando) return;
    setProcessando(true);
    setResumoExecucao(null);
    setTextoProgresso(rotuloInicial);
    try {
      const res = await importarNormasDoSenado(itens, {
        aoProgresso: ({ indice, total, sigla }) => {
          setTextoProgresso(
            total === 1
              ? `Baixando ${sigla} do Senado Federal…`
              : `Sincronizando ${sigla} (${indice} de ${total})…`
          );
        },
      });
      setResumoExecucao(res);
      setSelecionadosUrn({});
    } finally {
      setProcessando(false);
      setTextoProgresso('');
    }
  };

  const handleImportarTodosCodigos = () => {
    void executarImportacaoLote(
      itensConstituicaoECodigos.map((i) => ({
        urn: i.urn,
        nome: i.nome,
        sigla: i.sigla,
      })),
      'Conectando ao Senado Federal…'
    );
  };

  const handleImportarSelecionados = () => {
    const selecionados = CATALOGO_SENADO_OFICIAL.filter(
      (i) => !!selecionadosUrn[i.urn]
    ).map((i) => ({ urn: i.urn, nome: i.nome, sigla: i.sigla }));

    for (const r of resultadosBusca) {
      if (
        selecionadosUrn[r.urn] &&
        !selecionados.some((s) => s.urn === r.urn)
      ) {
        selecionados.push({
          urn: r.urn,
          nome: r.nome,
          sigla: gerarSiglaBusca(r),
        });
      }
    }

    void executarImportacaoLote(
      selecionados,
      'Importando seleção do Senado Federal…'
    );
  };

  const handleVerificarEAtualizarAgora = async () => {
    if (verificandoAtualizacoes || processando || sincronizandoSenadoAuto) return;
    setVerificandoAtualizacoes(true);
    setResumoExecucao(null);
    try {
      await executarSincronizacaoAutomaticaSenado({ forcar: true, silencioso: false });
      const lista = await verificarAtualizacoesSenado();
      const novoMapa: Record<string, StatusAtualizacaoSenado> = {};
      for (const s of lista) {
        novoMapa[s.urn.toLowerCase()] = s;
      }
      setMapaStatusAtualizacao(novoMapa);
    } finally {
      setVerificandoAtualizacoes(false);
    }
  };

  const handleAtualizarDesatualizados = async () => {
    const alvos = desatualizados;
    if (alvos.length === 0 || processando) return;
    setProcessando(true);
    setResumoExecucao(null);
    let atualizados = 0;
    let semMudancas = 0;
    const falhas: Array<{ sigla: string; erro: string }> = [];

    try {
      for (let i = 0; i < alvos.length; i++) {
        const alvo = alvos[i];
        setTextoProgresso(
          `Atualizando ${alvo.sigla} (${i + 1} de ${alvos.length})…`
        );
        try {
          const r = await atualizarCodigoDoSenado(alvo.codigoId, {
            silencioso: true,
          });
          if (r.atualizado) atualizados += 1;
          else semMudancas += 1;
        } catch (err) {
          falhas.push({
            sigla: alvo.sigla,
            erro: sanitizarMensagemErroUi(
              err instanceof Error ? err.message : undefined
            ),
          });
        }
      }
      setResumoExecucao({ importados: 0, atualizados, semMudancas, falhas });
      const lista = await verificarAtualizacoesSenado();
      const novoMapa: Record<string, StatusAtualizacaoSenado> = {};
      for (const s of lista) {
        novoMapa[s.urn.toLowerCase()] = s;
      }
      setMapaStatusAtualizacao(novoMapa);
    } finally {
      setProcessando(false);
      setTextoProgresso('');
    }
  };

  const handleBuscarSenado = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = buscaQuery.trim();
    if (q.length < 2 || buscandoSenado) return;
    setBuscandoSenado(true);
    setErroBusca(null);
    try {
      const res = await buscarNormasNoSenado(q);
      setResultadosBusca(res.itens);
    } catch (err) {
      setErroBusca(
        sanitizarMensagemErroUi(err instanceof Error ? err.message : undefined)
      );
      setResultadosBusca([]);
    } finally {
      setBuscandoSenado(false);
    }
  };

  const abrirArtigoDoHistorico = async (codigoId: string, artigoNumero: string) => {
    const normAlvo = normalizarNumeroArtigoParaComparacao(artigoNumero);
    if (normAlvo) {
      const arts = await db.artigos.where('codigoId').equals(codigoId).toArray();
      const encontrado = arts.find(
        (a) => normalizarNumeroArtigoParaComparacao(a.numero) === normAlvo
      );
      if (encontrado) {
        await abrirArtigoNoLeitor(codigoId, encontrado.id);
        return;
      }
    }
    await abrirArtigoNoLeitor(codigoId);
  };

  const renderLinhaCatalogo = (item: ItemCatalogoSenado) => {
    const instalado = codigosPorUrn.get(item.urn.toLowerCase());
    const statusAtual = mapaStatusAtualizacao[item.urn.toLowerCase()];
    const marcado = !!selecionadosUrn[item.urn];
    const urlSegura = sanitizarUrlSegura(
      instalado?.senadoUrl ||
        `https://normas.leg.br/?urn=${encodeURIComponent(item.urn)}`
    );
    const resumoRecente = instalado?.resumoUltimaAtualizacao;

    return (
      <div
        key={item.id}
        className={`flex flex-col gap-3 rounded-xl border p-3.5 sm:flex-row sm:items-center sm:justify-between transition-colors ${
          statusAtual?.temAtualizacao
            ? 'border-amber-400/70 bg-amber-50/40 dark:bg-amber-950/15'
            : marcado
            ? 'border-[var(--accent-primary)] bg-[var(--bg-subtle)]/50'
            : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)]/50'
        }`}
      >
        <div className="flex items-start gap-3 min-w-0 flex-1">
          <button
            type="button"
            disabled={processando}
            onClick={() => alternarSelecao(item.urn)}
            aria-label={`Selecionar ${item.nome}`}
            className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border transition-colors cursor-pointer ${
              marcado
                ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-white'
                : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-transparent hover:border-[var(--text-muted)]'
            }`}
          >
            <Check className="h-3.5 w-3.5" />
          </button>

          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded bg-[var(--bg-subtle)] px-2 py-0.5 font-mono-tabular text-xs font-semibold text-[var(--text-primary)]">
                {item.sigla}
              </span>
              <span className="text-sm font-semibold text-[var(--text-primary)]">
                {item.nome}
              </span>
              <span className="text-xs text-[var(--text-muted)]">
                · {item.normaResumo}
              </span>
              {instalado && (
                <span className="inline-flex items-center gap-1 rounded bg-emerald-100 px-2 py-0.5 text-[11px] font-medium text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                  <CheckCircle2 className="h-3 w-3" />
                  Na biblioteca ({instalado.totalArtigos} art.)
                </span>
              )}
              {statusAtual?.temAtualizacao && (
                <span className="inline-flex items-center gap-1 rounded bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                  <Sparkles className="h-3 w-3" />
                  Nova atualização no Senado
                </span>
              )}
              {resumoRecente &&
                (resumoRecente.adicionados > 0 ||
                  resumoRecente.revogados > 0 ||
                  resumoRecente.alterados > 0) && (
                  <button
                    type="button"
                    onClick={() => {
                      setFiltroCodigoHistorico(instalado!.id);
                      setApenasNovidades(true);
                      setAba('alteracoes');
                    }}
                    className="inline-flex items-center gap-1 rounded bg-[var(--bg-subtle)] px-2 py-0.5 text-[11px] font-medium text-[var(--accent-primary)] hover:underline cursor-pointer"
                  >
                    <FileDiff className="h-3 w-3" />
                    +{resumoRecente.adicionados} / -{resumoRecente.revogados} / ~{resumoRecente.alterados}
                  </button>
                )}
            </div>

            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              {item.descricao}
            </p>

            {(instalado || urlSegura) && (
              <div className="flex flex-wrap items-center gap-3 text-[11px] text-[var(--text-muted)]">
                {instalado?.ultimaSincronizacaoEm && (
                  <span>
                    Sincronizado em {formatarDataBR(instalado.ultimaSincronizacaoEm)}
                  </span>
                )}
                {instalado?.senadoDataAtualizacao && (
                  <span>
                    Versão Senado: {formatarDataSenado(instalado.senadoDataAtualizacao)}
                  </span>
                )}
                {urlSegura && (
                  <a
                    href={urlSegura}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[var(--accent-primary)] hover:underline"
                  >
                    Fonte oficial
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 pl-8 sm:pl-0">
          {instalado ? (
            <>
              <button
                type="button"
                disabled={processando}
                onClick={() => void abrirArtigoNoLeitor(instalado.id)}
                className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
              >
                Abrir
              </button>
              <button
                type="button"
                disabled={processando}
                onClick={() =>
                  void executarImportacaoLote(
                    [{ urn: item.urn, nome: item.nome, sigla: item.sigla }],
                    `Sincronizando ${item.sigla} com o Senado Federal…`
                  )
                }
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer ${
                  statusAtual?.temAtualizacao
                    ? 'bg-amber-600 text-white hover:bg-amber-700'
                    : 'border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
                }`}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                {statusAtual?.temAtualizacao ? 'Atualizar agora' : 'Sincronizar'}
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={processando}
              onClick={() =>
                void executarImportacaoLote(
                  [{ urn: item.urn, nome: item.nome, sigla: item.sigla }],
                  `Baixando ${item.sigla} do Senado Federal…`
                )
              }
              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3.5 py-1.5 text-xs font-medium text-white hover:opacity-90 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              Baixar
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Painel Superior: Automação e Ações Rápidas */}
      <section className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--bg-subtle)] text-[var(--accent-primary)]">
              <Landmark className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-[var(--text-primary)]">
                Constituição Federal e Códigos — Senado Federal
              </h2>
              <p className="mt-0.5 text-xs text-[var(--text-muted)] leading-relaxed">
                Importe e atualize normas diretamente do portal oficial do Senado Federal. Seus grifos, anotações, favoritos e revisões são sempre preservados.
              </p>
            </div>
          </div>

          <label className="inline-flex items-center gap-2.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-xs font-medium text-[var(--text-primary)] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={atualizacaoAutomaticaAtiva}
              onChange={(e) =>
                void atualizarPreferencias({
                  atualizacaoAutomaticaSenado: e.target.checked,
                })
              }
              className="h-4 w-4 accent-[var(--accent-primary)] cursor-pointer"
            />
            <span>Atualização automática (PECs, ECs e leis)</span>
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-[var(--bg-canvas)] px-3.5 py-2.5 text-xs text-[var(--text-secondary)]">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>
              Status:{' '}
              <strong className="text-[var(--text-primary)]">
                {sincronizandoSenadoAuto
                  ? 'Verificando novidades no Senado…'
                  : atualizacaoAutomaticaAtiva
                  ? 'Sincronização automática ativada (a cada 4h e ao abrir)'
                  : 'Sincronização manual'}
              </strong>
            </span>
            {configuracao.preferencias.ultimaVerificacaoSenadoEm && (
              <span className="text-[var(--text-muted)]">
                · Última verificação:{' '}
                {formatarDataHoraBR(configuracao.preferencias.ultimaVerificacaoSenadoEm)}
              </span>
            )}
          </div>

          {ultimoResumoSincSenado && ultimoResumoSincSenado.codigosAtualizados > 0 && (
            <span className="font-medium text-emerald-700 dark:text-emerald-400">
              Última sincronização atualizou {ultimoResumoSincSenado.siglasAtualizadas.join(', ')}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={processando}
              onClick={handleImportarTodosCodigos}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3.5 py-2 text-xs font-medium text-white hover:opacity-90 cursor-pointer disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              Baixar Constituição e Todos os Códigos ({itensConstituicaoECodigos.length})
            </button>

            {codigosSenadoInstalados.length > 0 && (
              <button
                type="button"
                disabled={processando || verificandoAtualizacoes || sincronizandoSenadoAuto}
                onClick={() => void handleVerificarEAtualizarAgora()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${
                    verificandoAtualizacoes || sincronizandoSenadoAuto ? 'animate-spin' : ''
                  }`}
                />
                Verificar e atualizar agora ({codigosSenadoInstalados.length})
              </button>
            )}

            {desatualizados.length > 0 && (
              <button
                type="button"
                disabled={processando}
                onClick={() => void handleAtualizarDesatualizados()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-2 text-xs font-medium text-white hover:bg-amber-700 cursor-pointer"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Aplicar {desatualizados.length} pendente(s)
              </button>
            )}
          </div>

          {qtdSelecionados > 0 && (
            <button
              type="button"
              disabled={processando}
              onClick={handleImportarSelecionados}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--accent-primary)] bg-[var(--bg-surface)] px-3 py-2 text-xs font-semibold text-[var(--accent-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              Importar selecionados ({qtdSelecionados})
            </button>
          )}
        </div>
      </section>

      {/* Sub-abas do Painel Senado */}
      <section className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-hairline)] px-4 py-2.5 sm:px-6">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setAba('constituicao_codigos')}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                aba === 'constituicao_codigos'
                  ? 'bg-[var(--bg-subtle)] text-[var(--text-primary)] font-semibold'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              Constituição e Códigos ({itensConstituicaoECodigos.length})
            </button>
            <button
              type="button"
              onClick={() => setAba('estatutos')}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                aba === 'estatutos'
                  ? 'bg-[var(--bg-subtle)] text-[var(--text-primary)] font-semibold'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              Estatutos e Leis ({itensEstatutos.length})
            </button>
            <button
              type="button"
              onClick={() => setAba('alteracoes')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                aba === 'alteracoes'
                  ? 'bg-[var(--bg-subtle)] text-[var(--text-primary)] font-semibold'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <FileDiff className="h-3.5 w-3.5" />
              <span>Adições, Revogações e PECs</span>
              {eventosHistorico.length > 0 && (
                <span className="rounded bg-[var(--bg-canvas)] px-1.5 py-0.5 font-mono-tabular text-[10px] text-[var(--text-secondary)]">
                  {totalNovidadesHistorico > 0
                    ? `${totalNovidadesHistorico} novas`
                    : eventosHistorico.length}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setAba('buscar')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                aba === 'buscar'
                  ? 'bg-[var(--bg-subtle)] text-[var(--text-primary)] font-semibold'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Search className="h-3.5 w-3.5" />
              Pesquisar lei no Senado
            </button>
          </div>

          {(aba === 'constituicao_codigos' || aba === 'estatutos') && (
            <button
              type="button"
              disabled={processando || listaAbaAtual.length === 0}
              onClick={selecionarTodosDaAba}
              className="text-xs font-medium text-[var(--accent-primary)] hover:underline cursor-pointer"
            >
              {listaAbaAtual.length > 0 &&
              listaAbaAtual.every((i) => !!selecionadosUrn[i.urn])
                ? 'Desmarcar todos'
                : 'Selecionar todos'}
            </button>
          )}
        </div>

        <div className="p-4 sm:p-6 space-y-4">
          {processando ? (
            <div className="flex min-h-[240px] flex-col items-center justify-center rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/60 p-8 text-center">
              <BookLoader
                size="md"
                texto={textoProgresso || 'Sincronizando com o Senado Federal…'}
                className="mx-auto"
              />
              <p className="mt-3 text-xs text-[var(--text-muted)]">
                Organizando artigos, divisões hierárquicas e histórico de alterações automaticamente.
              </p>
            </div>
          ) : (
            <>
              {resumoExecucao && (
                <div
                  className={`rounded-xl border p-3.5 text-xs ${
                    resumoExecucao.falhas.length > 0
                      ? 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200'
                      : 'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200'
                  }`}
                >
                  <p className="font-semibold">
                    Sincronização concluída: {resumoExecucao.importados} importado(s),{' '}
                    {resumoExecucao.atualizados} atualizado(s),{' '}
                    {resumoExecucao.semMudancas} já na versão mais recente.
                  </p>
                  {resumoExecucao.falhas.length > 0 && (
                    <ul className="mt-1.5 list-disc pl-4 space-y-0.5">
                      {resumoExecucao.falhas.map((f) => (
                        <li key={f.sigla}>
                          {f.sigla}: {sanitizarMensagemErroUi(f.erro)}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {aba === 'alteracoes' ? (
                <div className="space-y-4">
                  <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center">
                    <div className="relative flex-1 min-w-[200px]">
                      <Search
                        className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[var(--text-muted)]"
                        aria-hidden="true"
                      />
                      <input
                        type="text"
                        value={buscaHistorico}
                        onChange={(e) => setBuscaHistorico(e.target.value)}
                        placeholder="Filtrar por artigo (ex: 7º, 198), EC, PEC, Lei ou data (2026)..."
                        className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] py-1.5 pl-8 pr-8 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)]"
                      />
                      {buscaHistorico && (
                        <button
                          type="button"
                          onClick={() => setBuscaHistorico('')}
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                          aria-label="Limpar filtro do histórico"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>

                    <select
                      value={filtroCodigoHistorico}
                      onChange={(e) => setFiltroCodigoHistorico(e.target.value)}
                      aria-label="Filtrar por código"
                      className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                    >
                      <option value="todos">Todos os diplomas ({codigosSenadoInstalados.length})</option>
                      {codigosSenadoInstalados.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.sigla} — {c.nome}
                        </option>
                      ))}
                    </select>

                    <div className="flex flex-wrap items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-0.5 text-xs">
                      {(
                        [
                          { id: 'todos', rotulo: 'Todos' },
                          { id: 'adicionado', rotulo: 'Adicionados' },
                          { id: 'revogado', rotulo: 'Revogados' },
                          { id: 'alterado', rotulo: 'Alterados' },
                        ] as const
                      ).map((op) => (
                        <button
                          key={op.id}
                          type="button"
                          onClick={() => setFiltroTipoEvento(op.id)}
                          className={`rounded-md px-2.5 py-1 font-medium cursor-pointer transition-colors ${
                            filtroTipoEvento === op.id
                              ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                              : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          {op.rotulo}
                        </button>
                      ))}
                    </div>

                    {totalNovidadesHistorico > 0 && (
                      <label className="inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={apenasNovidades}
                          onChange={(e) => setApenasNovidades(e.target.checked)}
                          className="accent-[var(--accent-primary)]"
                        />
                        Só novidades recentes ({totalNovidadesHistorico})
                      </label>
                    )}
                  </div>

                  {codigosSenadoInstalados.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-[var(--border-hairline)] p-8 text-center text-xs text-[var(--text-muted)]">
                      Baixe a Constituição Federal ou algum Código nas abas anteriores para acompanhar aqui todas as adições, revogações, PECs/Emendas e datas oficiais.
                    </div>
                  ) : eventosFiltrados.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-[var(--border-hairline)] p-8 text-center text-xs text-[var(--text-muted)] space-y-2">
                      <p>Nenhum registro encontrado para os filtros aplicados.</p>
                      <button
                        type="button"
                        onClick={() => void handleVerificarEAtualizarAgora()}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        Sincronizar histórico do Senado agora
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {eventosFiltrados.slice(0, limiteHistorico).map((ev) => {
                        const r = ev.registro;
                        const badgeEstilo =
                          r.tipo === 'adicionado'
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                            : r.tipo === 'revogado'
                            ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                            : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300';
                        const rotuloTipo =
                          r.tipo === 'adicionado'
                            ? 'Adicionado'
                            : r.tipo === 'revogado'
                            ? 'Revogado'
                            : 'Alterado';

                        return (
                          <div
                            key={`${ev.codigoId}_${r.id}`}
                            className={`rounded-xl border p-3.5 space-y-2 ${
                              r.novoNaUltimaAtualizacao
                                ? 'border-[var(--accent-primary)]/60 bg-[var(--bg-subtle)]/40'
                                : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)]/50'
                            }`}
                          >
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-2">
                                <span
                                  className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold ${badgeEstilo}`}
                                >
                                  {r.tipo === 'adicionado' ? (
                                    <PlusCircle className="h-3 w-3" />
                                  ) : r.tipo === 'revogado' ? (
                                    <MinusCircle className="h-3 w-3" />
                                  ) : (
                                    <FileDiff className="h-3 w-3" />
                                  )}
                                  {rotuloTipo}
                                </span>

                                <span className="rounded bg-[var(--bg-subtle)] px-2 py-0.5 font-mono-tabular text-xs font-semibold text-[var(--text-primary)]">
                                  {ev.codigoSigla}
                                </span>

                                <span className="text-xs font-semibold text-[var(--text-primary)]">
                                  {r.dispositivo}
                                </span>

                                {r.novoNaUltimaAtualizacao && (
                                  <span className="inline-flex items-center gap-1 rounded bg-[var(--accent-primary)]/15 px-2 py-0.5 text-[11px] font-semibold text-[var(--accent-primary)]">
                                    <Sparkles className="h-3 w-3" />
                                    Detectado na atualização
                                  </span>
                                )}
                              </div>

                              <button
                                type="button"
                                onClick={() =>
                                  void abrirArtigoDoHistorico(ev.codigoId, r.artigoNumero)
                                }
                                className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer shrink-0"
                              >
                                Abrir artigo
                              </button>
                            </div>

                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-secondary)]">
                              {r.normaAlteradora && (
                                <span className="font-medium text-[var(--text-primary)]">
                                  {r.normaAlteradora}
                                </span>
                              )}
                              {r.dataEvento && (
                                <span className="font-mono-tabular">
                                  {r.tipo === 'adicionado'
                                    ? `Data de adição: ${r.dataEvento}`
                                    : r.tipo === 'revogado'
                                    ? `Data de revogação: ${r.dataEvento}`
                                    : `Data da alteração: ${r.dataEvento}`}
                                </span>
                              )}
                              {r.dataPublicacao && r.dataPublicacao !== r.dataEvento && (
                                <span className="text-[var(--text-muted)] font-mono-tabular">
                                  DOU: {r.dataPublicacao}
                                </span>
                              )}
                              {r.operacaoOriginal && (
                                <span className="text-[var(--text-muted)]">
                                  · {r.operacaoOriginal}
                                </span>
                              )}
                            </div>

                            {(r.nota || r.resumo || r.trechoAntes || r.trechoDepois) && (
                              <div className="space-y-1 text-xs text-[var(--text-muted)]">
                                {r.nota && (
                                  <p className="leading-relaxed text-[var(--text-secondary)]">
                                    {r.nota}
                                  </p>
                                )}
                                {!r.nota && r.resumo && (
                                  <p className="leading-relaxed">{r.resumo}</p>
                                )}
                                {r.trechoAntes && (
                                  <p className="rounded bg-rose-50/70 px-2.5 py-1.5 text-[11px] text-rose-900 dark:bg-rose-950/25 dark:text-rose-200">
                                    <strong>Antes:</strong> {r.trechoAntes}
                                  </p>
                                )}
                                {r.trechoDepois && (
                                  <p className="rounded bg-emerald-50/70 px-2.5 py-1.5 text-[11px] text-emerald-900 dark:bg-emerald-950/25 dark:text-emerald-200">
                                    <strong>Novo texto:</strong> {r.trechoDepois}
                                  </p>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}

                      {eventosFiltrados.length > limiteHistorico && (
                        <button
                          type="button"
                          onClick={() => setLimiteHistorico((n) => n + 100)}
                          className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] py-2 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
                        >
                          Mostrar mais ({eventosFiltrados.length - limiteHistorico} restante(s))
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ) : aba !== 'buscar' ? (
                <>
                  <div className="relative">
                    <Search
                      className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--text-muted)]"
                      aria-hidden="true"
                    />
                    <input
                      type="text"
                      value={filtroLocal}
                      onChange={(e) => setFiltroLocal(e.target.value)}
                      placeholder="Filtrar por nome, sigla (ex: CF/88, CC, CP, CLT, CTN) ou número da lei..."
                      className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] py-2 pl-9 pr-9 text-xs sm:text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)]"
                    />
                    {filtroLocal && (
                      <button
                        type="button"
                        onClick={() => setFiltroLocal('')}
                        aria-label="Limpar filtro"
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    )}
                  </div>

                  {listaAbaAtual.length === 0 ? (
                    <p className="py-10 text-center text-xs text-[var(--text-muted)]">
                      Nenhum diploma encontrado para "{filtroLocal}". Use a aba "Pesquisar lei no Senado" para buscar no catálogo federal completo.
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {listaAbaAtual.map((item) => renderLinhaCatalogo(item))}
                    </div>
                  )}
                </>
              ) : (
                <div className="space-y-4">
                  <form onSubmit={handleBuscarSenado} className="flex flex-wrap gap-2">
                    <div className="relative flex-1 min-w-[220px]">
                      <Search
                        className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--text-muted)]"
                        aria-hidden="true"
                      />
                      <input
                        type="text"
                        value={buscaQuery}
                        onChange={(e) => setBuscaQuery(e.target.value)}
                        placeholder="Ex: Maria da Penha, Lei 11.340, LGPD, Lei de Drogas..."
                        className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] py-2 pl-9 pr-3 text-xs sm:text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)]"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={buscandoSenado || buscaQuery.trim().length < 2}
                      className="rounded-lg bg-[var(--accent-primary)] px-4 py-2 text-xs font-medium text-white hover:opacity-90 cursor-pointer disabled:opacity-50"
                    >
                      {buscandoSenado ? 'Buscando…' : 'Pesquisar no Senado'}
                    </button>
                  </form>

                  {buscandoSenado ? (
                    <div className="py-10 text-center">
                      <BookLoader
                        size="sm"
                        texto="Consultando catálogo do Senado Federal…"
                        className="mx-auto"
                      />
                    </div>
                  ) : erroBusca ? (
                    <div className="rounded-xl border border-red-300 bg-red-50 p-4 text-xs text-red-800 dark:border-red-900 dark:bg-red-950/30 dark:text-red-200">
                      {erroBusca}
                    </div>
                  ) : resultadosBusca.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-[var(--border-hairline)] p-8 text-center text-xs text-[var(--text-muted)]">
                      Pesquise qualquer Lei Ordinária, Lei Complementar, Decreto-Lei ou Emenda Constitucional no acervo oficial do Senado Federal.
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {resultadosBusca.map((r) => {
                        const sigla = gerarSiglaBusca(r);
                        const instalado = codigosPorUrn.get(r.urn.toLowerCase());
                        const marcado = !!selecionadosUrn[r.urn];
                        return (
                          <div
                            key={r.urn}
                            className="flex flex-col gap-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/50 p-3.5 sm:flex-row sm:items-center sm:justify-between"
                          >
                            <div className="flex items-start gap-3 min-w-0 flex-1">
                              <button
                                type="button"
                                onClick={() => alternarSelecao(r.urn)}
                                aria-label={`Selecionar ${r.nome}`}
                                className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border transition-colors cursor-pointer ${
                                  marcado
                                    ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-white'
                                    : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-transparent'
                                }`}
                              >
                                <Check className="h-3.5 w-3.5" />
                              </button>

                              <div className="min-w-0 flex-1 space-y-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="rounded bg-[var(--bg-subtle)] px-2 py-0.5 font-mono-tabular text-xs font-semibold text-[var(--text-primary)]">
                                    {sigla}
                                  </span>
                                  <span className="text-sm font-semibold text-[var(--text-primary)]">
                                    {r.nome}
                                  </span>
                                  {r.apelido && (
                                    <span className="text-xs text-[var(--accent-primary)]">
                                      · {r.apelido}
                                    </span>
                                  )}
                                  {instalado && (
                                    <span className="inline-flex items-center gap-1 rounded bg-emerald-100 px-2 py-0.5 text-[11px] font-medium text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                                      <CheckCircle2 className="h-3 w-3" />
                                      Na biblioteca
                                    </span>
                                  )}
                                </div>
                                {r.ementa && (
                                  <p className="text-xs text-[var(--text-secondary)] line-clamp-2">
                                    {r.ementa}
                                  </p>
                                )}
                              </div>
                            </div>

                            <button
                              type="button"
                              onClick={() =>
                                void executarImportacaoLote(
                                  [{ urn: r.urn, nome: r.nome, sigla }],
                                  `Baixando ${sigla} do Senado Federal…`
                                )
                              }
                              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3.5 py-1.5 text-xs font-medium text-white hover:opacity-90 cursor-pointer"
                            >
                              <Download className="h-3.5 w-3.5" />
                              {instalado ? 'Sincronizar' : 'Importar'}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </section>
    </div>
  );
};
