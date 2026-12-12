import {
  ArrowLeft,
  ArrowUpRight,
  Bold,
  BookMarked,
  Check,
  ChevronDown,
  ChevronUp,
  Download,
  Edit3,
  FilePlus2,
  Highlighter,
  Italic,
  Layers,
  List,
  ListOrdered,
  MessageSquarePlus,
  NotebookPen,
  Plus,
  Printer,
  Search,
  Shield,
  Tag as TagIcon,
  Trash2,
  Unlink,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { ArticleBlockRenderer } from '@/src/components/ArticleBlockRenderer';
import { BookLoader, CarregandoPagina } from '@/src/components/BookLoader';
import { RichNoteEditor } from '@/src/components/RichNoteEditor';
import { SafeHtmlContent } from '@/src/components/SafeHtmlContent';
import { db } from '@/src/db/database';
import {
  type AgrupamentoExportacao,
  executarExportacao,
  type FormatoExportacao,
} from '@/src/export/exporters';
import { formatarHierarquiaResumo } from '@/src/parser/legalParser';
import { useLeiSecaStore } from '@/src/store/useLeiSecaStore';
import type { Anotacao, Artigo, Grifo, NotaCaderno } from '@/src/types/domain';
import {
  COR_CADERNO_PADRAO,
  CORES_CADERNO_PADRAO,
  obterCorCadernoSegura,
  prepararDadosExportacaoCaderno,
  resolverConteudoCaderno,
} from '@/src/utils/cadernoHelpers';
import { obterClasseContainerPagina } from '@/src/utils/layoutClasses';
import { extrairTextoDeHtmlSeguro, sanitizarHtmlSeguro } from '@/src/utils/security';
import {
  formatarDataHoraBR,
  formatarRotuloUnidade,
  MAX_TAGS_USUARIO,
  obterCorTagSegura,
} from '@/src/utils/studyHelpers';

type AbaCaderno = 'completo' | 'artigos' | 'grifos' | 'anotacoes';
type ModoExportacaoCaderno =
  | 'caderno_completo'
  | 'artigos_marcados_completos'
  | 'somente_esquematizado';

interface SelecaoPendenteCaderno {
  artigoId: string;
  codigoId: string;
  blocoId: string;
  inicio: number;
  fim: number;
  trecho: string;
  contextoAntes: string;
  contextoDepois: string;
  x: number;
  y: number;
  acima: boolean;
}

interface GrifoAtivoPopoverCaderno {
  grifo: Grifo;
  x: number;
  y: number;
  acima: boolean;
}

interface NovaNotaArtigoState {
  artigoId: string;
  codigoId: string;
  blocoId?: string;
  grifoId?: string;
  inicio?: number;
  fim?: number;
  trechoSelecionado?: string;
  corId?: string;
}

function calcularPosicaoPopoverFlutuante(rect: DOMRect): {
  x: number;
  y: number;
  acima: boolean;
} {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const margemLateral = 8;
  const larguraEstimada = Math.min(340, vw - margemLateral * 2);
  const metade = larguraEstimada / 2;

  const centroAlvo = rect.left + rect.width / 2;
  const x = Math.min(
    vw - metade - margemLateral,
    Math.max(metade + margemLateral, centroAlvo)
  );

  const acima = rect.top >= 150;
  const y = acima
    ? Math.min(vh - 24, Math.max(72, rect.top - 10))
    : Math.min(vh - 96, Math.max(64, rect.bottom + 10));

  return { x, y, acima };
}

function obterOffsetNoBloco(blocoEl: HTMLElement, container: Node, offset: number): number {
  let cursor: Node | null = container;
  while (cursor && cursor !== blocoEl) {
    if (cursor instanceof HTMLElement && cursor.dataset.segOffset !== undefined) {
      const base = parseInt(cursor.dataset.segOffset, 10);
      const range = document.createRange();
      range.selectNodeContents(cursor);
      range.setEnd(container, offset);
      return base + range.toString().length;
    }
    cursor = cursor.parentNode;
  }

  const range = document.createRange();
  range.selectNodeContents(blocoEl);
  range.setEnd(container, offset);
  return range.toString().length;
}

interface EditorNotaLivreProps {
  notaInicial?: NotaCaderno | null;
  artigosDisponiveis: Array<{ artigo: Artigo; sigla?: string }>;
  onSalvar: (dados: {
    id?: string;
    titulo: string;
    conteudoHtml: string;
    conteudoTexto: string;
    jurisprudencia?: string;
    artigoId?: string;
    codigoId?: string;
  }) => Promise<void>;
  onCancelar: () => void;
}

const EditorNotaLivre: React.FC<EditorNotaLivreProps> = ({
  notaInicial,
  artigosDisponiveis,
  onSalvar,
  onCancelar,
}) => {
  const editorRef = useRef<HTMLDivElement>(null);
  const [titulo, setTitulo] = useState(notaInicial?.titulo || '');
  const [jurisprudencia, setJurisprudencia] = useState(notaInicial?.jurisprudencia || '');
  const [artigoVinculadoId, setArtigoVinculadoId] = useState(notaInicial?.artigoId || '');
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    const htmlSeguro = sanitizarHtmlSeguro(notaInicial?.conteudoHtml || '');
    if (editorRef.current) {
      editorRef.current.innerHTML = htmlSeguro;
    }
  }, [notaInicial]);

  const executarComando = (cmd: string) => {
    editorRef.current?.focus();
    document.execCommand(cmd, false);
  };

  const handlePasteSeguro = (e: React.ClipboardEvent<HTMLDivElement>) => {
    e.preventDefault();
    const htmlColado = e.clipboardData.getData('text/html');
    const textoPlano = e.clipboardData.getData('text/plain');
    if (htmlColado) {
      const seguro = sanitizarHtmlSeguro(htmlColado);
      if (seguro) {
        document.execCommand('insertHTML', false, seguro);
      } else if (textoPlano) {
        document.execCommand('insertText', false, textoPlano);
      }
    } else if (textoPlano) {
      document.execCommand('insertText', false, textoPlano);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const html = sanitizarHtmlSeguro(editorRef.current?.innerHTML || '');
    const texto = extrairTextoDeHtmlSeguro(html);
    if (!texto && !jurisprudencia.trim()) return;
    setSalvando(true);
    try {
      const artVinculado = artigosDisponiveis.find(
        (item) => item.artigo.id === artigoVinculadoId
      );
      await onSalvar({
        id: notaInicial?.id,
        titulo: titulo.trim() || 'Anotação do caderno',
        conteudoHtml: html || `<p>${texto}</p>`,
        conteudoTexto: texto,
        jurisprudencia: jurisprudencia.trim() || undefined,
        artigoId: artVinculado?.artigo.id,
        codigoId: artVinculado?.artigo.codigoId,
      });
    } finally {
      setSalvando(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-xl border border-[var(--accent-primary)]/40 bg-[var(--bg-canvas)] p-4 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold text-[var(--text-primary)]">
          {notaInicial ? 'Editar anotação do caderno' : 'Nova anotação / resumo do caderno'}
        </span>
      </div>

      <input
        type="text"
        maxLength={200}
        value={titulo}
        onChange={(e) => setTitulo(e.target.value)}
        placeholder="Título da anotação (ex.: Requisitos da prisão preventiva)"
        className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 text-sm font-medium text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-1 focus:ring-[var(--accent-primary)]"
      />

      <div className="overflow-hidden rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
        <div className="flex items-center gap-1 border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2 py-1">
          <button
            type="button"
            onClick={() => executarComando('bold')}
            className="rounded p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] cursor-pointer"
            title="Negrito"
            aria-label="Negrito"
          >
            <Bold className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => executarComando('italic')}
            className="rounded p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] cursor-pointer"
            title="Itálico"
            aria-label="Itálico"
          >
            <Italic className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => executarComando('insertUnorderedList')}
            className="rounded p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] cursor-pointer"
            title="Lista com marcadores"
            aria-label="Lista com marcadores"
          >
            <List className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => executarComando('insertOrderedList')}
            className="rounded p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] cursor-pointer"
            title="Lista numerada"
            aria-label="Lista numerada"
          >
            <ListOrdered className="h-3.5 w-3.5" />
          </button>
        </div>

        <div
          ref={editorRef}
          contentEditable
          suppressContentEditableWarning
          onPaste={handlePasteSeguro}
          aria-label="Conteúdo da anotação do caderno"
          className="min-h-[110px] max-h-64 overflow-y-auto px-3 py-2.5 text-sm text-[var(--text-primary)] focus:outline-none [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5"
        />
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <input
          type="text"
          maxLength={2000}
          value={jurisprudencia}
          onChange={(e) => setJurisprudencia(e.target.value)}
          placeholder="Jurisprudência, súmula ou julgado (opcional)"
          className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
        />

        <select
          value={artigoVinculadoId}
          onChange={(e) => setArtigoVinculadoId(e.target.value)}
          aria-label="Vincular anotação a artigo do caderno"
          className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs text-[var(--text-primary)]"
        >
          <option value="">Anotação geral do caderno (sem artigo específico)</option>
          {artigosDisponiveis.map(({ artigo, sigla }) => (
            <option key={artigo.id} value={artigo.id}>
              {sigla ? `${sigla} · ` : ''}
              {formatarRotuloUnidade(artigo, { curto: true })}
            </option>
          ))}
        </select>
      </div>

      <div className="flex items-center justify-end gap-2 pt-1">
        <button
          type="button"
          onClick={onCancelar}
          className="rounded-lg px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] cursor-pointer whitespace-nowrap"
        >
          Cancelar
        </button>
        <button
          type="submit"
          disabled={salvando}
          className="rounded-lg bg-[var(--accent-primary)] px-3.5 py-1.5 text-xs font-medium text-white hover:opacity-90 disabled:opacity-50 cursor-pointer whitespace-nowrap"
        >
          {salvando ? 'Salvando…' : notaInicial ? 'Salvar alterações' : 'Salvar no caderno'}
        </button>
      </div>
    </form>
  );
};

export const NotebooksView: React.FC = () => {
  const {
    cadernoAtivoId,
    configuracao,
    definirCadernoAtivo,
    criarColecao,
    atualizarColecao,
    excluirColecao,
    alternarArtigoEmColecao,
    reordenarArtigosColecao,
    alternarGrifoEmColecao,
    alternarAnotacaoEmColecao,
    alternarTagColecao,
    salvarNotaLivreCaderno,
    removerNotaLivreCaderno,
    criarGrifo,
    alterarCorGrifo,
    removerGrifo,
    salvarAnotacao,
    removerAnotacao,
    abrirArtigoNoLeitor,
    mostrarToast,
  } = useLeiSecaStore();

  const colecoesRaw = useLiveQuery(
    () => db.colecoes.orderBy('atualizadoEm').reverse().toArray(),
    []
  );
  const codigosRaw = useLiveQuery(() => db.codigos.orderBy('ordem').toArray(), []);
  const artigosRaw = useLiveQuery(() => db.artigos.toArray(), []);
  const grifosRaw = useLiveQuery(() => db.grifos.toArray(), []);
  const anotacoesRaw = useLiveQuery(() => db.anotacoes.toArray(), []);
  const tagsRaw = useLiveQuery(() => db.tags.orderBy('nome').toArray(), []);

  const carregando =
    colecoesRaw === undefined ||
    codigosRaw === undefined ||
    artigosRaw === undefined ||
    grifosRaw === undefined ||
    anotacoesRaw === undefined ||
    tagsRaw === undefined;

  const colecoes = colecoesRaw || [];
  const codigos = codigosRaw || [];
  const artigos = artigosRaw || [];
  const grifos = grifosRaw || [];
  const anotacoes = anotacoesRaw || [];
  const tagsUsuario = tagsRaw || [];
  const cores = configuracao.cores;
  const temaEscuro = configuracao.preferencias.tema === 'escuro';

  const mapaCodigos = useMemo(() => new Map(codigos.map((c) => [c.id, c])), [codigos]);
  const mapaArtigos = useMemo(() => new Map(artigos.map((a) => [a.id, a])), [artigos]);
  const mapaTags = useMemo(
    () => new Map(tagsUsuario.map((t) => [t.nome.trim().toLowerCase(), t])),
    [tagsUsuario]
  );
  const mapaCores = useMemo(() => new Map(cores.map((c) => [c.id, c])), [cores]);

  const [buscaCaderno, setBuscaCaderno] = useState('');
  const [filtroTag, setFiltroTag] = useState('todas');
  const [abaAtiva, setAbaAtiva] = useState<AbaCaderno>('completo');

  // Modal Criar Caderno
  const [modalNovoAberto, setModalNovoAberto] = useState(false);
  const [novoNome, setNovoNome] = useState('');
  const [novaDesc, setNovaDesc] = useState('');
  const [novaCor, setNovaCor] = useState<string>(COR_CADERNO_PADRAO);
  const [novoModoTodos, setNovoModoTodos] = useState(true);

  // Edição inline do caderno ativo
  const [editandoMeta, setEditingMeta] = useState(false);
  const [editNome, setEditNome] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editCor, setEditCor] = useState<string>(COR_CADERNO_PADRAO);
  const [confirmandoExcluirId, setConfirmandoExcluirId] = useState<string | null>(null);
  const [popoverTagsAberto, setPopoverTagsAberto] = useState(false);

  // Modais de seleção (Artigos e Grifos/Anotações)
  const [modalArtigosAberto, setModalArtigosAberto] = useState(false);
  const [buscaArtigosModal, setBuscaArtigosModal] = useState('');
  const [codigoFiltroModal, setCodigoFiltroModal] = useState('todos');

  const [modalMarcacoesAberto, setModalMarcacoesAberto] = useState(false);
  const [abaModalMarcacoes, setAbaModalMarcacoes] = useState<'grifos' | 'anotacoes'>('grifos');
  const [buscaMarcacoesModal, setBuscaMarcacoesModal] = useState('');
  const [codigoMarcacoesModal, setCodigoMarcacoesModal] = useState('todos');

  // Editor de Nota Livre
  const [editorNotaLivreAberto, setEditorNotaLivreAberto] = useState(false);
  const [notaLivreEditando, setNotaLivreEditando] = useState<NotaCaderno | null>(null);

  // Grifo e anotação dentro do caderno
  const [selecaoPendente, setSelecaoPendente] = useState<SelecaoPendenteCaderno | null>(null);
  const [grifoPopover, setGrifoPopover] = useState<GrifoAtivoPopoverCaderno | null>(null);
  const [novaNotaArtigo, setNovaNotaArtigo] = useState<NovaNotaArtigoState | null>(null);
  const [notaArtigoEditandoId, setNotaArtigoEditandoId] = useState<string | null>(null);
  const interagindoPopoverRef = useRef(false);

  // Exportação direta do caderno
  const [modalExportarAberto, setModalExportarAberto] = useState(false);
  const [exportModoConteudo, setExportModoConteudo] =
    useState<ModoExportacaoCaderno>('caderno_completo');
  const [exportAgrupamento, setExportAgrupamento] =
    useState<AgrupamentoExportacao>('ordem_codigo');
  const [exportFormato, setExportFormato] = useState<Exclude<FormatoExportacao, 'json'>>('pdf');
  const [exportandoCaderno, setExportandoCaderno] = useState(false);

  const marcarInteracaoPopover = () => {
    interagindoPopoverRef.current = true;
    window.setTimeout(() => {
      interagindoPopoverRef.current = false;
    }, 300);
  };

  useEffect(() => {
    if (carregando || !cadernoAtivoId) return;
    if (!colecoes.some((c) => c.id === cadernoAtivoId)) {
      definirCadernoAtivo(null);
    }
  }, [carregando, colecoes, cadernoAtivoId, definirCadernoAtivo]);

  const cadernosFiltrados = useMemo(() => {
    const termo = buscaCaderno.trim().toLowerCase();
    return colecoes.filter((col) => {
      if (filtroTag !== 'todas') {
        const temTag = (col.tags || []).some(
          (t) => t.trim().toLowerCase() === filtroTag.trim().toLowerCase()
        );
        if (!temTag) return false;
      }
      if (termo) {
        const bateNome = col.nome.toLowerCase().includes(termo);
        const bateDesc = col.descricao?.toLowerCase().includes(termo) ?? false;
        const bateNotas = (col.notasLivres || []).some(
          (n) =>
            n.titulo.toLowerCase().includes(termo) ||
            n.conteudoTexto.toLowerCase().includes(termo)
        );
        if (!bateNome && !bateDesc && !bateNotas) return false;
      }
      return true;
    });
  }, [colecoes, filtroTag, buscaCaderno]);

  const cadernoAtivo = useMemo(
    () => (cadernoAtivoId ? colecoes.find((c) => c.id === cadernoAtivoId) || null : null),
    [colecoes, cadernoAtivoId]
  );

  // Limpa estados transitórios ao trocar de caderno
  useEffect(() => {
    setEditingMeta(false);
    setConfirmandoExcluirId(null);
    setPopoverTagsAberto(false);
    setEditorNotaLivreAberto(false);
    setNotaLivreEditando(null);
    setNovaNotaArtigo(null);
    setNotaArtigoEditandoId(null);
    setSelecaoPendente(null);
    setGrifoPopover(null);
    setModalExportarAberto(false);
  }, [cadernoAtivo?.id]);

  const conteudoResolvido = useMemo(() => {
    if (!cadernoAtivo) return null;
    return resolverConteudoCaderno(cadernoAtivo, {
      codigos,
      artigos,
      grifos,
      anotacoes,
    });
  }, [cadernoAtivo, codigos, artigos, grifos, anotacoes]);

  const dadosExportacaoCaderno = useMemo(() => {
    if (!cadernoAtivo || !modalExportarAberto) return null;
    const somenteTrechosGrifados = exportModoConteudo === 'somente_esquematizado';
    const incluirTextoIntegral = exportModoConteudo !== 'somente_esquematizado';
    const incluirArtigosSemMarcacoes = exportModoConteudo === 'caderno_completo';

    return prepararDadosExportacaoCaderno(
      cadernoAtivo,
      { codigos, artigos, grifos, anotacoes },
      cores,
      {
        escopo:
          exportModoConteudo === 'caderno_completo' ? 'codigo_inteiro' : 'somente_marcados',
        somenteTrechosGrifados,
        incluirTextoIntegral,
        incluirArtigosSemMarcacoes,
        agrupamento: exportAgrupamento,
        formato: exportFormato,
      }
    );
  }, [
    cadernoAtivo,
    modalExportarAberto,
    codigos,
    artigos,
    grifos,
    anotacoes,
    cores,
    exportModoConteudo,
    exportAgrupamento,
    exportFormato,
  ]);

  const handleExportarCaderno = async () => {
    if (!dadosExportacaoCaderno) return;
    setExportandoCaderno(true);
    try {
      await executarExportacao(dadosExportacaoCaderno);
      mostrarToast(
        `Caderno exportado em ${exportFormato === 'markdown' ? 'MD' : exportFormato.toUpperCase()}.`,
        'sucesso'
      );
      setModalExportarAberto(false);
    } catch (err) {
      mostrarToast(
        err instanceof Error ? err.message : 'Falha ao exportar este caderno.',
        'erro'
      );
    } finally {
      setExportandoCaderno(false);
    }
  };

  // Captura seleção de texto dentro de artigos do caderno
  const processarSelecaoTexto = useCallback(() => {
    if (!cadernoAtivo || !conteudoResolvido) return;
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
      if (!interagindoPopoverRef.current) setSelecaoPendente(null);
      return;
    }
    const range = sel.getRangeAt(0);
    if (sel.toString().trim().length < 2) {
      if (!interagindoPopoverRef.current) setSelecaoPendente(null);
      return;
    }

    let node: Node | null = range.commonAncestorContainer;
    let blocoEl: HTMLElement | null = null;
    let artigoEl: HTMLElement | null = null;
    while (node) {
      if (node instanceof HTMLElement) {
        if (!blocoEl && node.dataset.blocoId) blocoEl = node;
        if (!artigoEl && node.dataset.cadernoArtigoId) artigoEl = node;
      }
      node = node.parentNode;
    }

    if (!blocoEl || !artigoEl) {
      if (!interagindoPopoverRef.current) setSelecaoPendente(null);
      return;
    }

    const blocoId = blocoEl.dataset.blocoId!;
    const artigoId = artigoEl.dataset.cadernoArtigoId!;
    const art = mapaArtigos.get(artigoId);
    const bloco = art?.blocos.find((b) => b.id === blocoId);
    if (!art || !bloco) return;

    const offA = obterOffsetNoBloco(blocoEl, range.startContainer, range.startOffset);
    const offB = obterOffsetNoBloco(blocoEl, range.endContainer, range.endOffset);
    const inicio = Math.max(0, Math.min(offA, offB));
    const fim = Math.min(bloco.texto.length, Math.max(offA, offB));
    if (fim <= inicio) return;

    const trechoLiteral = bloco.texto.slice(inicio, fim);
    const pos = calcularPosicaoPopoverFlutuante(range.getBoundingClientRect());
    setGrifoPopover(null);
    setSelecaoPendente({
      artigoId: art.id,
      codigoId: art.codigoId,
      blocoId,
      inicio,
      fim,
      trecho: trechoLiteral,
      contextoAntes: bloco.texto.slice(Math.max(0, inicio - 24), inicio),
      contextoDepois: bloco.texto.slice(fim, Math.min(bloco.texto.length, fim + 24)),
      x: pos.x,
      y: pos.y,
      acima: pos.acima,
    });
  }, [cadernoAtivo, conteudoResolvido, mapaArtigos]);

  useEffect(() => {
    let timer: number | null = null;
    const onSelectionChange = () => {
      if (timer) window.clearTimeout(timer);
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || sel.toString().trim().length < 2) {
        timer = window.setTimeout(() => {
          if (interagindoPopoverRef.current) return;
          const atual = window.getSelection();
          if (!atual || atual.isCollapsed || atual.toString().trim().length < 2) {
            setSelecaoPendente(null);
          }
        }, 70);
        return;
      }
      timer = window.setTimeout(() => {
        const atual = window.getSelection();
        if (!atual || atual.isCollapsed || atual.toString().trim().length < 2) {
          if (!interagindoPopoverRef.current) setSelecaoPendente(null);
          return;
        }
        processarSelecaoTexto();
      }, 240);
    };
    document.addEventListener('selectionchange', onSelectionChange);
    return () => {
      if (timer) window.clearTimeout(timer);
      document.removeEventListener('selectionchange', onSelectionChange);
    };
  }, [processarSelecaoTexto]);

  useEffect(() => {
    if (!selecaoPendente && !grifoPopover) return;
    const onPointerDownFora = (e: PointerEvent) => {
      const alvo = e.target as HTMLElement | null;
      if (!alvo) return;
      if (alvo.closest('[data-popover-grifo="true"]')) return;
      if (grifoPopover && !alvo.closest('[data-grifo-id]')) {
        setGrifoPopover(null);
      }
      if (selecaoPendente) {
        window.setTimeout(() => {
          if (interagindoPopoverRef.current) return;
          const sel = window.getSelection();
          if (!sel || sel.isCollapsed || sel.toString().trim().length < 2) {
            setSelecaoPendente(null);
          }
        }, 120);
      }
    };
    document.addEventListener('pointerdown', onPointerDownFora);
    return () => document.removeEventListener('pointerdown', onPointerDownFora);
  }, [selecaoPendente, grifoPopover]);

  const aplicarGrifoNoCaderno = async (corId: string) => {
    if (!selecaoPendente || !cadernoAtivo) return;
    const grifoCriado = await criarGrifo({
      codigoId: selecaoPendente.codigoId,
      artigoId: selecaoPendente.artigoId,
      blocoId: selecaoPendente.blocoId,
      corId,
      inicio: selecaoPendente.inicio,
      fim: selecaoPendente.fim,
      trecho: selecaoPendente.trecho,
      contextoAntes: selecaoPendente.contextoAntes,
      contextoDepois: selecaoPendente.contextoDepois,
    });
    if (!(cadernoAtivo.grifoIds || []).includes(grifoCriado.id)) {
      await alternarGrifoEmColecao(cadernoAtivo.id, grifoCriado.id, selecaoPendente.artigoId);
    }
    window.getSelection()?.removeAllRanges();
    setSelecaoPendente(null);
  };

  const iniciarNotaDeSelecaoNoCaderno = async () => {
    if (!selecaoPendente || !cadernoAtivo) return;
    const grifoCriado = await criarGrifo({
      codigoId: selecaoPendente.codigoId,
      artigoId: selecaoPendente.artigoId,
      blocoId: selecaoPendente.blocoId,
      corId: cores[0]?.id || 'amarelo',
      inicio: selecaoPendente.inicio,
      fim: selecaoPendente.fim,
      trecho: selecaoPendente.trecho,
      contextoAntes: selecaoPendente.contextoAntes,
      contextoDepois: selecaoPendente.contextoDepois,
    });
    if (!(cadernoAtivo.grifoIds || []).includes(grifoCriado.id)) {
      await alternarGrifoEmColecao(cadernoAtivo.id, grifoCriado.id, selecaoPendente.artigoId);
    }
    setNovaNotaArtigo({
      artigoId: selecaoPendente.artigoId,
      codigoId: selecaoPendente.codigoId,
      blocoId: selecaoPendente.blocoId,
      grifoId: grifoCriado.id,
      inicio: selecaoPendente.inicio,
      fim: selecaoPendente.fim,
      trechoSelecionado: selecaoPendente.trecho,
      corId: grifoCriado.corId,
    });
    window.getSelection()?.removeAllRanges();
    setSelecaoPendente(null);
  };

  // Candidatos filtrados para o Modal de Artigos
  const artigosModalFiltrados = useMemo(() => {
    if (!modalArtigosAberto) return [];
    const termo = buscaArtigosModal.trim().toLowerCase();
    const filtrados = artigos.filter((art) => {
      if (codigoFiltroModal !== 'todos' && art.codigoId !== codigoFiltroModal) return false;
      if (!termo) return true;
      const cod = mapaCodigos.get(art.codigoId);
      return (
        art.numero.toLowerCase().includes(termo) ||
        (art.epigrafe?.toLowerCase().includes(termo) ?? false) ||
        art.textoIntegral.toLowerCase().includes(termo) ||
        (cod?.sigla.toLowerCase().includes(termo) ?? false) ||
        (cod?.nome.toLowerCase().includes(termo) ?? false)
      );
    });
    filtrados.sort((a, b) => {
      const codA = mapaCodigos.get(a.codigoId)?.ordem ?? 9999;
      const codB = mapaCodigos.get(b.codigoId)?.ordem ?? 9999;
      if (codA !== codB) return codA - codB;
      return a.ordem - b.ordem;
    });
    return filtrados.slice(0, 80);
  }, [modalArtigosAberto, artigos, buscaArtigosModal, codigoFiltroModal, mapaCodigos]);

  // Candidatos filtrados para o Modal de Grifos e Anotações
  const grifosModalFiltrados = useMemo(() => {
    if (!modalMarcacoesAberto || abaModalMarcacoes !== 'grifos') return [];
    const termo = buscaMarcacoesModal.trim().toLowerCase();
    return grifos
      .filter((g) => {
        if (codigoMarcacoesModal !== 'todos' && g.codigoId !== codigoMarcacoesModal) return false;
        if (!termo) return true;
        const art = mapaArtigos.get(g.artigoId);
        return (
          g.trecho.toLowerCase().includes(termo) ||
          (art?.numero.toLowerCase().includes(termo) ?? false)
        );
      })
      .sort((a, b) => b.atualizadoEm - a.atualizadoEm)
      .slice(0, 80);
  }, [
    modalMarcacoesAberto,
    abaModalMarcacoes,
    grifos,
    codigoMarcacoesModal,
    buscaMarcacoesModal,
    mapaArtigos,
  ]);

  const anotacoesModalFiltradas = useMemo(() => {
    if (!modalMarcacoesAberto || abaModalMarcacoes !== 'anotacoes') return [];
    const termo = buscaMarcacoesModal.trim().toLowerCase();
    return anotacoes
      .filter((n) => {
        if (codigoMarcacoesModal !== 'todos' && n.codigoId !== codigoMarcacoesModal) return false;
        if (!termo) return true;
        const art = mapaArtigos.get(n.artigoId);
        return (
          n.conteudoTexto.toLowerCase().includes(termo) ||
          (n.trechoSelecionado?.toLowerCase().includes(termo) ?? false) ||
          (n.jurisprudencia?.toLowerCase().includes(termo) ?? false) ||
          (art?.numero.toLowerCase().includes(termo) ?? false)
        );
      })
      .sort((a, b) => b.atualizadoEm - a.atualizadoEm)
      .slice(0, 80);
  }, [
    modalMarcacoesAberto,
    abaModalMarcacoes,
    anotacoes,
    codigoMarcacoesModal,
    buscaMarcacoesModal,
    mapaArtigos,
  ]);

  const moverArtigoNoCaderno = async (artigoId: string, direcao: -1 | 1) => {
    if (!cadernoAtivo) return;
    const lista = [...cadernoAtivo.artigoIds];
    const idx = lista.indexOf(artigoId);
    if (idx === -1) return;
    const novoIdx = idx + direcao;
    if (novoIdx < 0 || novoIdx >= lista.length) return;
    const [item] = lista.splice(idx, 1);
    lista.splice(novoIdx, 0, item);
    await reordenarArtigosColecao(cadernoAtivo.id, lista);
  };

  const handleCriarCaderno = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!novoNome.trim()) return;
    const criado = await criarColecao(novoNome, novaDesc, {
      cor: novaCor,
      incluirTodasMarcacoesDosArtigos: novoModoTodos,
    });
    setModalNovoAberto(false);
    setNovoNome('');
    setNovaDesc('');
    setNovaCor(COR_CADERNO_PADRAO);
    setNovoModoTodos(true);
    definirCadernoAtivo(criado.id);
  };

  if (carregando) {
    return <CarregandoPagina texto="Carregando cadernos específicos…" />;
  }

  const artigosDisponiveisEditor = (conteudoResolvido?.artigosOrdenados || []).map((item) => ({
    artigo: item.artigo,
    sigla: item.codigo?.sigla || item.codigo?.nome,
  }));

  return (
    <div className={obterClasseContainerPagina('space-y-5')}>
      {!cadernoAtivo || !conteudoResolvido ? (
        <>
          {/* Cabeçalho da Lista de Cadernos */}
          <div className="print-hidden flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
                Cadernos Específicos
              </h1>
              <p className="mt-1 text-sm text-[var(--text-muted)]">
                Crie cadernos individuais por disciplina ou tema e abra um caderno para editar artigos, grifos, anotações e exportar.
              </p>
            </div>

            <button
              type="button"
              onClick={() => setModalNovoAberto(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3.5 py-2 text-xs font-medium text-white hover:opacity-90 cursor-pointer whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Novo caderno
            </button>
          </div>

          {colecoes.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--border-hairline)] bg-[var(--bg-surface)] px-6 py-14 text-center space-y-3">
              <BookMarked className="mx-auto h-10 w-10 text-[var(--accent-primary)]" aria-hidden="true" />
              <div className="space-y-1 max-w-md mx-auto">
                <h2 className="text-base font-semibold text-[var(--text-primary)]">
                  Monte seu primeiro caderno por disciplina
                </h2>
                <p className="text-xs leading-relaxed text-[var(--text-muted)]">
                  Separe mentalmente cada matéria (ex.: “Direito Penal — Parte Geral”, “Constitucional — Controle”). Reúna artigos de leis diferentes, faça resumos próprios, destaque trechos e exporte ou imprima o caderno pronto.
                </p>
              </div>
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => setModalNovoAberto(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-4 py-2 text-xs font-medium text-white hover:opacity-90 cursor-pointer whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  Criar primeiro caderno
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Busca e Filtro */}
              <div className="flex flex-col gap-2.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3.5 sm:flex-row sm:items-center">
                <div className="relative flex-1">
                  <Search
                    className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-[var(--text-muted)]"
                    aria-hidden="true"
                  />
                  <input
                    type="text"
                    value={buscaCaderno}
                    onChange={(e) => setBuscaCaderno(e.target.value)}
                    placeholder="Buscar caderno ou anotação…"
                    className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] py-1.5 pl-8 pr-3 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
                  />
                </div>

                {tagsUsuario.length > 0 && (
                  <select
                    value={filtroTag}
                    onChange={(e) => setFiltroTag(e.target.value)}
                    aria-label="Filtrar cadernos por tag"
                    className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs text-[var(--text-primary)] sm:w-52"
                  >
                    <option value="todas">Todas as tags</option>
                    {tagsUsuario.map((t) => (
                      <option key={t.id} value={t.nome}>
                        #{t.nome}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {/* Grade de Cadernos */}
              {cadernosFiltrados.length === 0 ? (
                <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-8 text-center">
                  <p className="text-xs text-[var(--text-muted)]">
                    Nenhum caderno corresponde à busca.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
                  {cadernosFiltrados.map((col) => {
                    const corCad = obterCorCadernoSegura(col.cor);
                    const qtdArt = col.artigoIds.length;
                    const qtdNotas = (col.notasLivres || []).length;
                    const qtdPins = (col.grifoIds || []).length + (col.anotacaoIds || []).length;
                    const isolado = col.incluirTodasMarcacoesDosArtigos === false;

                    return (
                      <button
                        key={col.id}
                        type="button"
                        onClick={() => definirCadernoAtivo(col.id)}
                        className="group flex flex-col justify-between gap-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 text-left transition-colors hover:border-[var(--accent-primary)]/40 hover:bg-[var(--bg-canvas)] cursor-pointer"
                      >
                        <div className="space-y-2">
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-start gap-2.5 min-w-0">
                              <span
                                className="mt-1.5 h-3 w-3 shrink-0 rounded-xs"
                                style={{ backgroundColor: corCad }}
                                aria-hidden="true"
                              />
                              <h2 className="text-base font-semibold leading-snug text-[var(--text-primary)] line-clamp-2">
                                {col.nome}
                              </h2>
                            </div>
                            {isolado && (
                              <Shield
                                className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--accent-primary)]"
                                aria-label="Modo isolado ativo"
                              />
                            )}
                          </div>

                          {col.descricao && (
                            <p className="line-clamp-2 text-xs leading-relaxed text-[var(--text-muted)]">
                              {col.descricao}
                            </p>
                          )}
                        </div>

                        <div className="space-y-2 border-t border-[var(--border-hairline)] pt-2.5">
                          {col.tags && col.tags.length > 0 && (
                            <p className="truncate text-[11px] text-[var(--text-secondary)]">
                              {col.tags.map((t) => `#${t}`).join(' · ')}
                            </p>
                          )}

                          <div className="flex items-center justify-between gap-2">
                            <p className="text-[11px] font-mono-tabular text-[var(--text-muted)]">
                              {qtdArt} {qtdArt === 1 ? 'artigo' : 'artigos'}
                              {' · '}
                              {qtdNotas} {qtdNotas === 1 ? 'nota' : 'notas'}
                              {qtdPins > 0 ? ` · ${qtdPins} vínculo(s)` : ''}
                            </p>
                            <span className="text-[11px] font-medium text-[var(--accent-primary)] opacity-80 group-hover:opacity-100 whitespace-nowrap">
                              Abrir →
                            </span>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </>
      ) : (
        <section className="space-y-4 min-w-0">
          {/* Barra Superior do Caderno Aberto */}
          <div className="print-hidden flex flex-wrap items-center justify-between gap-2.5">
            <button
              type="button"
              onClick={() => definirCadernoAtivo(null)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer whitespace-nowrap"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Todos os cadernos ({colecoes.length})
            </button>

            <button
              type="button"
              onClick={() => setModalNovoAberto(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] cursor-pointer whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Novo caderno
            </button>
          </div>

          {/* Cabeçalho do Caderno */}
          <div className="print-hidden rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 space-y-4">
                  {editandoMeta ? (
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        await atualizarColecao(cadernoAtivo.id, {
                          nome: editNome,
                          descricao: editDesc,
                          cor: editCor,
                        });
                        setEditingMeta(false);
                        mostrarToast('Caderno atualizado.', 'sucesso');
                      }}
                      className="space-y-3"
                    >
                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                        <input
                          type="text"
                          required
                          maxLength={200}
                          value={editNome}
                          onChange={(e) => setEditNome(e.target.value)}
                          placeholder="Nome do caderno"
                          className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-sm font-semibold text-[var(--text-primary)]"
                        />
                        <input
                          type="text"
                          maxLength={1000}
                          value={editDesc}
                          onChange={(e) => setEditDesc(e.target.value)}
                          placeholder="Descrição ou foco de estudo (opcional)"
                          className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--text-primary)]"
                        />
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs text-[var(--text-muted)] mr-1">Cor:</span>
                          {CORES_CADERNO_PADRAO.map((c) => (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() => setEditCor(c.hex)}
                              title={c.nome}
                              aria-label={`Cor ${c.nome}`}
                              style={{ backgroundColor: c.hex }}
                              className={`h-6 w-6 rounded-full cursor-pointer transition-transform ${
                                editCor.toLowerCase() === c.hex.toLowerCase()
                                  ? 'ring-2 ring-offset-2 ring-[var(--accent-primary)] scale-105'
                                  : 'opacity-80 hover:opacity-100'
                              }`}
                            />
                          ))}
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingMeta(false)}
                            className="rounded-lg px-3 py-1.5 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
                          >
                            Cancelar
                          </button>
                          <button
                            type="submit"
                            className="rounded-lg bg-[var(--accent-primary)] px-3.5 py-1.5 text-xs font-medium text-white hover:opacity-90 cursor-pointer whitespace-nowrap"
                          >
                            Salvar
                          </button>
                        </div>
                      </div>
                    </form>
                  ) : (
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex items-center gap-2.5">
                          <span
                            className="h-3.5 w-3.5 shrink-0 rounded-xs"
                            style={{ backgroundColor: obterCorCadernoSegura(cadernoAtivo.cor) }}
                            aria-hidden="true"
                          />
                          <h2 className="text-xl font-semibold tracking-tight text-[var(--text-primary)] break-words">
                            {cadernoAtivo.nome}
                          </h2>
                          <button
                            type="button"
                            onClick={() => {
                              setEditNome(cadernoAtivo.nome);
                              setEditDesc(cadernoAtivo.descricao || '');
                              setEditCor(obterCorCadernoSegura(cadernoAtivo.cor));
                              setEditingMeta(true);
                            }}
                            className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer"
                            title="Editar nome e cor do caderno"
                            aria-label="Editar nome e cor do caderno"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        {cadernoAtivo.descricao && (
                          <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                            {cadernoAtivo.descricao}
                          </p>
                        )}
                        <p className="text-xs font-mono-tabular text-[var(--text-muted)]">
                          {conteudoResolvido.estatisticas.totalArtigos}{' '}
                          {conteudoResolvido.estatisticas.totalArtigos === 1 ? 'artigo' : 'artigos'}
                          {' · '}
                          {conteudoResolvido.estatisticas.totalGrifos}{' '}
                          {conteudoResolvido.estatisticas.totalGrifos === 1 ? 'grifo' : 'grifos'}
                          {' · '}
                          {conteudoResolvido.estatisticas.totalAnotacoesArtigo +
                            conteudoResolvido.estatisticas.totalNotasLivres}{' '}
                          anotações
                          {' · '}
                          {conteudoResolvido.estatisticas.totalCodigos}{' '}
                          {conteudoResolvido.estatisticas.totalCodigos === 1 ? 'código' : 'códigos'}
                        </p>
                      </div>

                      {/* Ações de Exportação, Impressão e Exclusão */}
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => window.print()}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer whitespace-nowrap"
                          title="Imprimir este caderno"
                        >
                          <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                          Imprimir
                        </button>
                        <button
                          type="button"
                          onClick={() => setModalExportarAberto(true)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3 py-1.5 text-xs font-medium text-white hover:opacity-90 cursor-pointer whitespace-nowrap"
                        >
                          <Download className="h-3.5 w-3.5" aria-hidden="true" />
                          Exportar
                        </button>

                        {confirmandoExcluirId === cadernoAtivo.id ? (
                          <div className="flex items-center gap-1 rounded-lg border border-red-300 bg-red-50 px-2 py-1 dark:border-red-900/60 dark:bg-red-950/30">
                            <button
                              type="button"
                              onClick={async () => {
                                await excluirColecao(cadernoAtivo.id);
                                setConfirmandoExcluirId(null);
                              }}
                              className="text-xs font-semibold text-red-700 dark:text-red-300 hover:underline cursor-pointer whitespace-nowrap"
                            >
                              Confirmar
                            </button>
                            <span className="text-xs text-red-400">·</span>
                            <button
                              type="button"
                              onClick={() => setConfirmandoExcluirId(null)}
                              className="text-xs text-[var(--text-secondary)] hover:underline cursor-pointer"
                            >
                              Cancelar
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmandoExcluirId(cadernoAtivo.id)}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border-hairline)] text-[var(--text-muted)] hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/30 cursor-pointer"
                            title="Excluir caderno"
                            aria-label="Excluir caderno"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Barra de Isolamento Disciplinar + Ações de Conteúdo */}
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-hairline)] pt-3.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setModalArtigosAberto(true)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer whitespace-nowrap"
                      >
                        <Plus className="h-3.5 w-3.5 text-[var(--accent-primary)]" aria-hidden="true" />
                        Adicionar artigos
                      </button>

                      <button
                        type="button"
                        onClick={() => setModalMarcacoesAberto(true)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer whitespace-nowrap"
                      >
                        <Highlighter className="h-3.5 w-3.5 text-[var(--accent-primary)]" aria-hidden="true" />
                        Vincular grifos / notas
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setNotaLivreEditando(null);
                          setEditorNotaLivreAberto(true);
                          if (abaAtiva === 'artigos' || abaAtiva === 'grifos') {
                            setAbaAtiva('completo');
                          }
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer whitespace-nowrap"
                      >
                        <FilePlus2 className="h-3.5 w-3.5 text-[var(--accent-primary)]" aria-hidden="true" />
                        Nova anotação
                      </button>

                      <div className="relative">
                        <button
                          type="button"
                          onClick={() => setPopoverTagsAberto((v) => !v)}
                          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium cursor-pointer whitespace-nowrap ${
                            popoverTagsAberto || (cadernoAtivo.tags?.length ?? 0) > 0
                              ? 'border-[var(--accent-primary)]/40 bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                              : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
                          }`}
                        >
                          <TagIcon className="h-3.5 w-3.5" aria-hidden="true" />
                          Tags ({cadernoAtivo.tags?.length ?? 0}/{MAX_TAGS_USUARIO})
                        </button>

                        {popoverTagsAberto && (
                          <div className="absolute left-0 top-full z-30 mt-1.5 w-64 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3 shadow-xl space-y-2">
                            <p className="text-xs font-semibold text-[var(--text-primary)]">
                              Tags do caderno
                            </p>
                            {tagsUsuario.length === 0 ? (
                              <p className="text-[11px] text-[var(--text-muted)]">
                                Nenhuma tag criada ainda. Crie tags nas Configurações.
                              </p>
                            ) : (
                              <div className="flex flex-wrap gap-1.5">
                                {tagsUsuario.map((tGer) => {
                                  const ativa = (cadernoAtivo.tags || []).some(
                                    (t) => t.trim().toLowerCase() === tGer.nome.trim().toLowerCase()
                                  );
                                  return (
                                    <button
                                      key={tGer.id}
                                      type="button"
                                      onClick={() =>
                                        void alternarTagColecao(cadernoAtivo.id, tGer.nome)
                                      }
                                      className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs cursor-pointer ${
                                        ativa
                                          ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)]/10 font-medium text-[var(--text-primary)]'
                                          : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)]'
                                      }`}
                                    >
                                      <span
                                        className="h-2 w-2 rounded-full shrink-0"
                                        style={{ backgroundColor: obterCorTagSegura(tGer.cor) }}
                                      />
                                      #{tGer.nome}
                                      {ativa && <Check className="h-2.5 w-2.5" />}
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Controle de Isolamento Disciplinar */}
                    <div
                      className="inline-flex rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-0.5"
                      role="group"
                      aria-label="Modo de inclusão de marcações no caderno"
                    >
                      <button
                        type="button"
                        onClick={() =>
                          void atualizarColecao(cadernoAtivo.id, {
                            incluirTodasMarcacoesDosArtigos: true,
                          })
                        }
                        title="Mostra todos os grifos e notas de cada artigo incluído no caderno"
                        className={`rounded-md px-2.5 py-1 text-[11px] font-medium cursor-pointer whitespace-nowrap ${
                          conteudoResolvido.incluirTodasMarcacoesDosArtigos
                            ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                            : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        Todas dos artigos
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void atualizarColecao(cadernoAtivo.id, {
                            incluirTodasMarcacoesDosArtigos: false,
                          })
                        }
                        title="Isola apenas os grifos e anotações explicitamente vinculados a este caderno"
                        className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium cursor-pointer whitespace-nowrap ${
                          !conteudoResolvido.incluirTodasMarcacoesDosArtigos
                            ? 'bg-[var(--bg-surface)] text-[var(--accent-primary)] shadow-xs'
                            : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        <Shield className="h-3 w-3" aria-hidden="true" />
                        Modo isolado
                      </button>
                    </div>
                  </div>

                  {!conteudoResolvido.incluirTodasMarcacoesDosArtigos && (
                    <p className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-[11px] text-[var(--text-secondary)]">
                      <strong>Modo isolado ativo:</strong> apenas os grifos e anotações criados ou vinculados diretamente a este caderno aparecem aqui e nas exportações, mesmo que o mesmo artigo seja usado em outras matérias.
                    </p>
                  )}

                  {/* Abas de Visualização */}
                  <div className="flex flex-wrap gap-1 border-t border-[var(--border-hairline)] pt-3">
                    {(
                      [
                        { id: 'completo', rotulo: 'Caderno completo' },
                        {
                          id: 'artigos',
                          rotulo: `Artigos (${conteudoResolvido.estatisticas.totalArtigos})`,
                        },
                        {
                          id: 'grifos',
                          rotulo: `Grifos (${conteudoResolvido.estatisticas.totalGrifos})`,
                        },
                        {
                          id: 'anotacoes',
                          rotulo: `Anotações (${
                            conteudoResolvido.estatisticas.totalNotasLivres +
                            conteudoResolvido.estatisticas.totalAnotacoesArtigo
                          })`,
                        },
                      ] as const
                    ).map((aba) => (
                      <button
                        key={aba.id}
                        type="button"
                        onClick={() => setAbaAtiva(aba.id)}
                        className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                          abaAtiva === aba.id
                            ? 'bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                            : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {aba.rotulo}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Conteúdo Principal do Caderno (Imprimível via .print-area) */}
                <div className="print-area space-y-5">
                  {/* Cabeçalho visível somente na impressão pelo navegador */}
                  <div className="hidden print:block border-b border-slate-300 pb-4 mb-4">
                    <p className="text-[10px] uppercase tracking-wider text-slate-500">
                      Estudo de Lei Seca · Caderno Específico
                    </p>
                    <h1 className="text-2xl font-bold text-slate-900 mt-1">
                      {cadernoAtivo.nome}
                    </h1>
                    {cadernoAtivo.descricao && (
                      <p className="text-xs text-slate-600 mt-1">{cadernoAtivo.descricao}</p>
                    )}
                  </div>

                  {/* Editor inline de anotação própria do caderno */}
                  {editorNotaLivreAberto && (
                    <div className="print-hidden">
                      <EditorNotaLivre
                        notaInicial={notaLivreEditando}
                        artigosDisponiveis={artigosDisponiveisEditor}
                        onCancelar={() => {
                          setEditorNotaLivreAberto(false);
                          setNotaLivreEditando(null);
                        }}
                        onSalvar={async (dados) => {
                          await salvarNotaLivreCaderno(cadernoAtivo.id, dados);
                          setEditorNotaLivreAberto(false);
                          setNotaLivreEditando(null);
                          mostrarToast('Anotação salva no caderno.', 'sucesso');
                        }}
                      />
                    </div>
                  )}

                  {/* ABA: CADERNO COMPLETO */}
                  {abaAtiva === 'completo' && (
                    <div className="space-y-5">
                      {/* Bloco 1: Anotações e Resumos Próprios do Caderno */}
                      {conteudoResolvido.notasLivres.length > 0 && (
                        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 space-y-3">
                          <div className="flex items-center justify-between gap-2">
                            <h3 className="text-sm font-semibold text-[var(--text-primary)] flex items-center gap-2">
                              <NotebookPen
                                className="h-4 w-4 text-[var(--accent-primary)]"
                                aria-hidden="true"
                              />
                              Anotações e Resumos do Caderno (
                              {conteudoResolvido.notasLivres.length})
                            </h3>
                          </div>

                          <div className="divide-y divide-[var(--border-hairline)]">
                            {conteudoResolvido.notasLivres.map((nota) => {
                              const artRef = nota.artigoId
                                ? mapaArtigos.get(nota.artigoId)
                                : undefined;
                              const codRef = artRef
                                ? mapaCodigos.get(artRef.codigoId)
                                : nota.codigoId
                                ? mapaCodigos.get(nota.codigoId)
                                : undefined;
                              return (
                                <div key={nota.id} className="py-3.5 first:pt-1 last:pb-1 space-y-2">
                                  <div className="flex flex-wrap items-start justify-between gap-2">
                                    <div className="space-y-0.5 min-w-0">
                                      <h4 className="text-sm font-semibold text-[var(--text-primary)]">
                                        {nota.titulo}
                                      </h4>
                                      <p className="text-[11px] text-[var(--text-muted)] tabular-nums">
                                        {formatarDataHoraBR(nota.atualizadoEm)}
                                        {artRef && (
                                          <>
                                            {' · '}
                                            <button
                                              type="button"
                                              onClick={() =>
                                                void abrirArtigoNoLeitor(artRef.codigoId, artRef.id)
                                              }
                                              className="font-medium text-[var(--accent-primary)] hover:underline cursor-pointer"
                                            >
                                              {codRef?.sigla || 'Doc'} ·{' '}
                                              {formatarRotuloUnidade(artRef, { curto: true })}
                                            </button>
                                          </>
                                        )}
                                      </p>
                                    </div>
                                    <div className="print-hidden flex items-center gap-1">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setNotaLivreEditando(nota);
                                          setEditorNotaLivreAberto(true);
                                        }}
                                        className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer"
                                        aria-label="Editar anotação do caderno"
                                      >
                                        <Edit3 className="h-3.5 w-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          void removerNotaLivreCaderno(cadernoAtivo.id, nota.id)
                                        }
                                        className="rounded p-1 text-[var(--text-muted)] hover:text-red-600 cursor-pointer"
                                        aria-label="Excluir anotação do caderno"
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                      </button>
                                    </div>
                                  </div>

                                  <SafeHtmlContent
                                    html={nota.conteudoHtml || nota.conteudoTexto}
                                    className="legal-prose-wrap text-sm leading-relaxed text-[var(--text-primary)] [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5"
                                  />

                                  {nota.jurisprudencia && (
                                    <p className="text-xs text-[var(--text-secondary)]">
                                      <strong>Jurisprudência / Súmula:</strong>{' '}
                                      {nota.jurisprudencia}
                                    </p>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {/* Bloco 2: Artigos com Seleção/Grifo Direto e Anotações */}
                      {conteudoResolvido.artigosOrdenados.length === 0 ? (
                        conteudoResolvido.notasLivres.length === 0 && (
                          <div className="rounded-xl border border-dashed border-[var(--border-hairline)] bg-[var(--bg-surface)] p-10 text-center space-y-2.5">
                            <Layers className="mx-auto h-8 w-8 text-[var(--text-muted)]" aria-hidden="true" />
                            <p className="text-sm font-medium text-[var(--text-primary)]">
                              Este caderno ainda está vazio
                            </p>
                            <p className="text-xs text-[var(--text-muted)] max-w-md mx-auto">
                              Use os botões acima para adicionar artigos da sua biblioteca, vincular grifos e notas existentes ou escrever anotações próprias deste caderno.
                            </p>
                          </div>
                        )
                      ) : (
                        conteudoResolvido.artigosOrdenados.map(
                          ({ artigo, codigo, explicitoNoCaderno }, idxArt) => {
                            const gsArt =
                              conteudoResolvido.grifosPorArtigo.get(artigo.id) || [];
                            const nsArt =
                              conteudoResolvido.anotacoesPorArtigo.get(artigo.id) || [];
                            const hier = formatarHierarquiaResumo(artigo.hierarquia);

                            return (
                              <article
                                key={artigo.id}
                                data-caderno-artigo-id={artigo.id}
                                className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 sm:p-6 space-y-3.5"
                              >
                                <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[var(--border-hairline)] pb-3">
                                  <div className="min-w-0 space-y-0.5">
                                    {hier && (
                                      <p className="text-[11px] font-medium text-[var(--text-muted)] leading-snug break-words">
                                        {hier}
                                      </p>
                                    )}
                                    <h3 className="text-base font-semibold text-[var(--text-primary)] font-mono-tabular">
                                      {codigo?.sigla ? `${codigo.sigla} · ` : ''}
                                      {formatarRotuloUnidade(artigo)}
                                      {artigo.epigrafe && artigo.tipoUnidade !== 'secao'
                                        ? ` — ${artigo.epigrafe}`
                                        : ''}
                                    </h3>
                                  </div>

                                  <div className="print-hidden flex flex-wrap items-center gap-1">
                                    {explicitoNoCaderno && (
                                      <>
                                        <button
                                          type="button"
                                          disabled={idxArt === 0}
                                          onClick={() => void moverArtigoNoCaderno(artigo.id, -1)}
                                          className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] disabled:opacity-30 cursor-pointer"
                                          title="Mover para cima"
                                          aria-label="Mover artigo para cima"
                                        >
                                          <ChevronUp className="h-3.5 w-3.5" />
                                        </button>
                                        <button
                                          type="button"
                                          disabled={
                                            idxArt >= cadernoAtivo.artigoIds.length - 1
                                          }
                                          onClick={() => void moverArtigoNoCaderno(artigo.id, 1)}
                                          className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] disabled:opacity-30 cursor-pointer"
                                          title="Mover para baixo"
                                          aria-label="Mover artigo para baixo"
                                        >
                                          <ChevronDown className="h-3.5 w-3.5" />
                                        </button>
                                      </>
                                    )}

                                    <button
                                      type="button"
                                      onClick={() =>
                                        setNovaNotaArtigo({
                                          artigoId: artigo.id,
                                          codigoId: artigo.codigoId,
                                        })
                                      }
                                      className="inline-flex items-center gap-1 rounded-md border border-[var(--border-hairline)] px-2 py-1 text-[11px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] cursor-pointer whitespace-nowrap"
                                    >
                                      <MessageSquarePlus className="h-3 w-3" aria-hidden="true" />
                                      Anotar
                                    </button>

                                    <button
                                      type="button"
                                      onClick={() =>
                                        void abrirArtigoNoLeitor(artigo.codigoId, artigo.id)
                                      }
                                      className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-[var(--accent-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer whitespace-nowrap"
                                    >
                                      Leitor
                                      <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                                    </button>

                                    {explicitoNoCaderno && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          void alternarArtigoEmColecao(cadernoAtivo.id, artigo.id)
                                        }
                                        className="rounded p-1 text-[var(--text-muted)] hover:text-red-600 cursor-pointer"
                                        title="Remover artigo deste caderno"
                                        aria-label="Remover artigo deste caderno"
                                      >
                                        <X className="h-3.5 w-3.5" />
                                      </button>
                                    )}
                                  </div>
                                </div>

                                {/* Texto Integral do Artigo com Grifos deste Caderno */}
                                <div className="space-y-2.5 text-[15px] leading-relaxed font-legal-sans">
                                  {artigo.blocos.map((bloco) => (
                                    <ArticleBlockRenderer
                                      key={bloco.id}
                                      artigoNumero={artigo.numero}
                                      tipoUnidade={artigo.tipoUnidade}
                                      bloco={bloco}
                                      grifos={gsArt}
                                      anotacoes={nsArt}
                                      cores={cores}
                                      temaEscuro={temaEscuro}
                                      ocultarRemissoes={
                                        !!configuracao.preferencias.ocultarRemissoes
                                      }
                                      modoMemorizacao={false}
                                      revelarTudo={false}
                                      onClicarGrifo={(g, rect) => {
                                        const pos = calcularPosicaoPopoverFlutuante(rect);
                                        setSelecaoPendente(null);
                                        setGrifoPopover({
                                          grifo: g,
                                          x: pos.x,
                                          y: pos.y,
                                          acima: pos.acima,
                                        });
                                      }}
                                      onClicarIconeNota={(nota) => {
                                        setNotaArtigoEditandoId(nota.id);
                                      }}
                                    />
                                  ))}
                                </div>

                                {/* Nova anotação neste artigo (direto no caderno) */}
                                {novaNotaArtigo && novaNotaArtigo.artigoId === artigo.id && (
                                  <div className="print-hidden rounded-xl border border-[var(--accent-primary)]/40 bg-[var(--bg-canvas)] p-3.5">
                                    <p className="mb-2 text-xs font-semibold text-[var(--text-primary)]">
                                      Nova anotação em {formatarRotuloUnidade(artigo, { curto: true })}
                                    </p>
                                    <RichNoteEditor
                                      conteudoInicialHtml=""
                                      tagsIniciais={[]}
                                      trechoSelecionado={novaNotaArtigo.trechoSelecionado}
                                      onCancelar={() => setNovaNotaArtigo(null)}
                                      onSalvar={async (dados) => {
                                        const salva = await salvarAnotacao({
                                          codigoId: novaNotaArtigo.codigoId,
                                          artigoId: novaNotaArtigo.artigoId,
                                          blocoId: novaNotaArtigo.blocoId,
                                          grifoId: novaNotaArtigo.grifoId,
                                          inicio: novaNotaArtigo.inicio,
                                          fim: novaNotaArtigo.fim,
                                          trechoSelecionado: novaNotaArtigo.trechoSelecionado,
                                          corId: novaNotaArtigo.corId,
                                          ...dados,
                                        });
                                        if (
                                          !(cadernoAtivo.anotacaoIds || []).includes(salva.id)
                                        ) {
                                          await alternarAnotacaoEmColecao(
                                            cadernoAtivo.id,
                                            salva.id,
                                            artigo.id
                                          );
                                        }
                                        setNovaNotaArtigo(null);
                                      }}
                                    />
                                  </div>
                                )}

                                {/* Anotações vinculadas a este artigo dentro do caderno */}
                                {nsArt.length > 0 && (
                                  <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5 space-y-2.5">
                                    <p className="text-xs font-semibold text-[var(--text-primary)]">
                                      Anotações deste artigo no caderno
                                    </p>
                                    <div className="divide-y divide-[var(--border-hairline)]">
                                      {nsArt.map((nota) => {
                                        const editandoEsta = notaArtigoEditandoId === nota.id;
                                        const fixadaNoCaderno = (
                                          cadernoAtivo.anotacaoIds || []
                                        ).includes(nota.id);
                                        return (
                                          <div
                                            key={nota.id}
                                            className="py-2.5 first:pt-0 last:pb-0 space-y-1.5"
                                          >
                                            {editandoEsta ? (
                                              <RichNoteEditor
                                                conteudoInicialHtml={nota.conteudoHtml}
                                                jurisprudenciaInicial={nota.jurisprudencia}
                                                tagsIniciais={nota.tags}
                                                trechoSelecionado={nota.trechoSelecionado}
                                                onCancelar={() => setNotaArtigoEditandoId(null)}
                                                onSalvar={async (dados) => {
                                                  await salvarAnotacao({
                                                    ...nota,
                                                    ...dados,
                                                  });
                                                  setNotaArtigoEditandoId(null);
                                                }}
                                                onExcluir={async () => {
                                                  await removerAnotacao(nota.id);
                                                  setNotaArtigoEditandoId(null);
                                                }}
                                              />
                                            ) : (
                                              <>
                                                <div className="flex items-start justify-between gap-2">
                                                  {nota.trechoSelecionado ? (
                                                    <p className="text-xs italic text-[var(--text-secondary)]">
                                                      “{nota.trechoSelecionado}”
                                                    </p>
                                                  ) : (
                                                    <span className="text-[11px] text-[var(--text-muted)]">
                                                      Nota no artigo
                                                    </span>
                                                  )}
                                                  <div className="print-hidden flex items-center gap-1 shrink-0">
                                                    <button
                                                      type="button"
                                                      onClick={() =>
                                                        setNotaArtigoEditandoId(nota.id)
                                                      }
                                                      className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-surface)] cursor-pointer"
                                                      title="Editar anotação"
                                                      aria-label="Editar anotação"
                                                    >
                                                      <Edit3 className="h-3 w-3" />
                                                    </button>
                                                    {fixadaNoCaderno && (
                                                      <button
                                                        type="button"
                                                        onClick={() =>
                                                          void alternarAnotacaoEmColecao(
                                                            cadernoAtivo.id,
                                                            nota.id
                                                          )
                                                        }
                                                        className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-surface)] cursor-pointer"
                                                        title="Desvincular anotação deste caderno"
                                                        aria-label="Desvincular anotação deste caderno"
                                                      >
                                                        <Unlink className="h-3 w-3" />
                                                      </button>
                                                    )}
                                                  </div>
                                                </div>
                                                <SafeHtmlContent
                                                  html={nota.conteudoHtml || nota.conteudoTexto}
                                                  className="legal-prose-wrap text-xs leading-relaxed text-[var(--text-primary)] [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5"
                                                />
                                                {nota.jurisprudencia && (
                                                  <p className="text-[11px] text-[var(--text-secondary)]">
                                                    <strong>Jurisprudência:</strong>{' '}
                                                    {nota.jurisprudencia}
                                                  </p>
                                                )}
                                              </>
                                            )}
                                          </div>
                                        );
                                      })}
                                    </div>
                                  </div>
                                )}
                              </article>
                            );
                          }
                        )
                      )}
                    </div>
                  )}

                  {/* ABA: ARTIGOS */}
                  {abaAtiva === 'artigos' && (
                    <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] divide-y divide-[var(--border-hairline)]">
                      {conteudoResolvido.artigosOrdenados.length === 0 ? (
                        <div className="p-10 text-center space-y-2">
                          <p className="text-sm font-medium text-[var(--text-primary)]">
                            Nenhum artigo adicionado a este caderno
                          </p>
                          <button
                            type="button"
                            onClick={() => setModalArtigosAberto(true)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3 py-1.5 text-xs font-medium text-white cursor-pointer"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            Adicionar artigos
                          </button>
                        </div>
                      ) : (
                        conteudoResolvido.artigosOrdenados.map(
                          ({ artigo, codigo, explicitoNoCaderno }, idxArt) => {
                            const qtdG =
                              conteudoResolvido.grifosPorArtigo.get(artigo.id)?.length || 0;
                            const qtdN =
                              conteudoResolvido.anotacoesPorArtigo.get(artigo.id)?.length || 0;
                            return (
                              <div
                                key={artigo.id}
                                className="flex flex-wrap items-center justify-between gap-3 p-4"
                              >
                                <div className="min-w-0 flex-1 space-y-0.5">
                                  <p className="text-sm font-semibold text-[var(--text-primary)] font-mono-tabular">
                                    {codigo?.sigla ? `${codigo.sigla} · ` : ''}
                                    {formatarRotuloUnidade(artigo)}
                                    {artigo.epigrafe && artigo.tipoUnidade !== 'secao'
                                      ? ` — ${artigo.epigrafe}`
                                      : ''}
                                  </p>
                                  <p className="text-xs text-[var(--text-muted)] line-clamp-1">
                                    {artigo.textoIntegral}
                                  </p>
                                  <p className="text-[11px] font-mono-tabular text-[var(--text-muted)]">
                                    {qtdG} grifo(s) · {qtdN} anotação(ões)
                                    {!explicitoNoCaderno && ' · incluído via marcação vinculada'}
                                  </p>
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  {explicitoNoCaderno && (
                                    <>
                                      <button
                                        type="button"
                                        disabled={idxArt === 0}
                                        onClick={() => void moverArtigoNoCaderno(artigo.id, -1)}
                                        className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] disabled:opacity-30 cursor-pointer"
                                        aria-label="Mover artigo para cima"
                                      >
                                        <ChevronUp className="h-4 w-4" />
                                      </button>
                                      <button
                                        type="button"
                                        disabled={idxArt >= cadernoAtivo.artigoIds.length - 1}
                                        onClick={() => void moverArtigoNoCaderno(artigo.id, 1)}
                                        className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] disabled:opacity-30 cursor-pointer"
                                        aria-label="Mover artigo para baixo"
                                      >
                                        <ChevronDown className="h-4 w-4" />
                                      </button>
                                    </>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void abrirArtigoNoLeitor(artigo.codigoId, artigo.id)
                                    }
                                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-hairline)] px-2.5 py-1 text-xs font-medium text-[var(--accent-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer whitespace-nowrap"
                                  >
                                    Abrir
                                    <ArrowUpRight className="h-3 w-3" />
                                  </button>
                                  {explicitoNoCaderno && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void alternarArtigoEmColecao(cadernoAtivo.id, artigo.id)
                                      }
                                      className="rounded p-1 text-[var(--text-muted)] hover:text-red-600 cursor-pointer"
                                      aria-label="Remover artigo do caderno"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          }
                        )
                      )}
                    </div>
                  )}

                  {/* ABA: GRIFOS */}
                  {abaAtiva === 'grifos' && (
                    <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] divide-y divide-[var(--border-hairline)]">
                      {conteudoResolvido.estatisticas.totalGrifos === 0 ? (
                        <div className="p-10 text-center space-y-2">
                          <p className="text-sm font-medium text-[var(--text-primary)]">
                            Nenhum grifo neste caderno
                          </p>
                          <p className="text-xs text-[var(--text-muted)]">
                            Selecione trechos nos artigos da aba “Caderno completo” ou vincule grifos existentes de qualquer código.
                          </p>
                          <button
                            type="button"
                            onClick={() => {
                              setAbaModalMarcacoes('grifos');
                              setModalMarcacoesAberto(true);
                            }}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3 py-1.5 text-xs font-medium text-white cursor-pointer"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            Vincular grifos
                          </button>
                        </div>
                      ) : (
                        conteudoResolvido.artigosOrdenados.flatMap(({ artigo, codigo }) =>
                          (conteudoResolvido.grifosPorArtigo.get(artigo.id) || []).map((g) => {
                            const cor = mapaCores.get(g.corId);
                            const fixado = (cadernoAtivo.grifoIds || []).includes(g.id);
                            return (
                              <div key={g.id} className="p-4 space-y-2">
                                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                  <div className="flex items-center gap-2">
                                    <span
                                      className="h-2.5 w-2.5 rounded-xs shrink-0"
                                      style={{
                                        backgroundColor: cor?.hexBorder || '#eab308',
                                      }}
                                    />
                                    <span className="font-semibold text-[var(--text-primary)] font-mono-tabular">
                                      {codigo?.sigla ? `${codigo.sigla} · ` : ''}
                                      {formatarRotuloUnidade(artigo, { curto: true })}
                                    </span>
                                    <span className="text-[var(--text-muted)]">
                                      {cor?.nome || g.corId}
                                    </span>
                                  </div>

                                  <div className="flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void abrirArtigoNoLeitor(artigo.codigoId, artigo.id)
                                      }
                                      className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent-primary)] hover:underline cursor-pointer"
                                    >
                                      Leitor
                                      <ArrowUpRight className="h-3 w-3" />
                                    </button>
                                    {fixado && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          void alternarGrifoEmColecao(cadernoAtivo.id, g.id)
                                        }
                                        className="rounded p-1 text-[var(--text-muted)] hover:text-red-600 cursor-pointer"
                                        title="Desvincular grifo deste caderno"
                                        aria-label="Desvincular grifo deste caderno"
                                      >
                                        <Unlink className="h-3.5 w-3.5" />
                                      </button>
                                    )}
                                  </div>
                                </div>
                                <p className="text-sm leading-relaxed text-[var(--text-primary)]">
                                  <mark
                                    style={{
                                      backgroundColor: temaEscuro
                                        ? cor?.hexBgDark
                                        : cor?.hexBg || '#fef08a',
                                    }}
                                    className="rounded-xs px-1 text-inherit"
                                  >
                                    {g.trecho}
                                  </mark>
                                </p>
                              </div>
                            );
                          })
                        )
                      )}
                    </div>
                  )}

                  {/* ABA: ANOTAÇÕES */}
                  {abaAtiva === 'anotacoes' && (
                    <div className="space-y-4">
                      <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                            Anotações do caderno
                          </h3>
                          <p className="text-xs text-[var(--text-muted)]">
                            Combine resumos livres deste caderno com notas vinculadas aos artigos.
                          </p>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setNotaLivreEditando(null);
                              setEditorNotaLivreAberto(true);
                            }}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3 py-1.5 text-xs font-medium text-white cursor-pointer whitespace-nowrap"
                          >
                            <FilePlus2 className="h-3.5 w-3.5" />
                            Nova anotação própria
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setAbaModalMarcacoes('anotacoes');
                              setModalMarcacoesAberto(true);
                            }}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] cursor-pointer whitespace-nowrap"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            Vincular nota de artigo
                          </button>
                        </div>
                      </div>

                      {conteudoResolvido.notasLivres.length === 0 &&
                      conteudoResolvido.estatisticas.totalAnotacoesArtigo === 0 ? (
                        <div className="rounded-xl border border-dashed border-[var(--border-hairline)] bg-[var(--bg-surface)] p-10 text-center text-xs text-[var(--text-muted)]">
                          Nenhuma anotação cadastrada ou vinculada neste caderno ainda.
                        </div>
                      ) : (
                        <div className="divide-y divide-[var(--border-hairline)] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
                          {conteudoResolvido.notasLivres.map((nota) => (
                            <div key={nota.id} className="p-4 space-y-2">
                              <div className="flex items-start justify-between gap-2">
                                <div>
                                  <span className="text-[11px] font-medium text-[var(--accent-primary)]">
                                    Anotação própria do caderno
                                  </span>
                                  <h4 className="text-sm font-semibold text-[var(--text-primary)]">
                                    {nota.titulo}
                                  </h4>
                                </div>
                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setNotaLivreEditando(nota);
                                      setEditorNotaLivreAberto(true);
                                    }}
                                    className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] cursor-pointer"
                                    aria-label="Editar anotação própria"
                                  >
                                    <Edit3 className="h-3.5 w-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void removerNotaLivreCaderno(cadernoAtivo.id, nota.id)
                                    }
                                    className="rounded p-1 text-[var(--text-muted)] hover:text-red-600 cursor-pointer"
                                    aria-label="Excluir anotação própria"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </div>
                              <SafeHtmlContent
                                html={nota.conteudoHtml || nota.conteudoTexto}
                                className="legal-prose-wrap text-sm leading-relaxed text-[var(--text-primary)] [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5"
                              />
                              {nota.jurisprudencia && (
                                <p className="text-xs text-[var(--text-secondary)]">
                                  <strong>Jurisprudência:</strong> {nota.jurisprudencia}
                                </p>
                              )}
                            </div>
                          ))}

                          {conteudoResolvido.artigosOrdenados.flatMap(({ artigo, codigo }) =>
                            (conteudoResolvido.anotacoesPorArtigo.get(artigo.id) || []).map(
                              (nota: Anotacao) => {
                                const fixada = (cadernoAtivo.anotacaoIds || []).includes(
                                  nota.id
                                );
                                return (
                                  <div key={nota.id} className="p-4 space-y-2">
                                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                      <span className="font-semibold text-[var(--text-primary)] font-mono-tabular">
                                        {codigo?.sigla ? `${codigo.sigla} · ` : ''}
                                        {formatarRotuloUnidade(artigo, { curto: true })}
                                      </span>
                                      <div className="flex items-center gap-1.5">
                                        <button
                                          type="button"
                                          onClick={() =>
                                            void abrirArtigoNoLeitor(artigo.codigoId, artigo.id)
                                          }
                                          className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent-primary)] hover:underline cursor-pointer"
                                        >
                                          Leitor
                                          <ArrowUpRight className="h-3 w-3" />
                                        </button>
                                        {fixada && (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              void alternarAnotacaoEmColecao(
                                                cadernoAtivo.id,
                                                nota.id
                                              )
                                            }
                                            className="rounded p-1 text-[var(--text-muted)] hover:text-red-600 cursor-pointer"
                                            title="Desvincular nota deste caderno"
                                            aria-label="Desvincular nota deste caderno"
                                          >
                                            <Unlink className="h-3.5 w-3.5" />
                                          </button>
                                        )}
                                      </div>
                                    </div>
                                    {nota.trechoSelecionado && (
                                      <p className="rounded bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs italic text-[var(--text-secondary)]">
                                        “{nota.trechoSelecionado}”
                                      </p>
                                    )}
                                    <SafeHtmlContent
                                      html={nota.conteudoHtml || nota.conteudoTexto}
                                      className="legal-prose-wrap text-sm leading-relaxed text-[var(--text-primary)] [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5"
                                    />
                                    {nota.jurisprudencia && (
                                      <p className="text-xs text-[var(--text-secondary)]">
                                        <strong>Jurisprudência:</strong> {nota.jurisprudencia}
                                      </p>
                                    )}
                                  </div>
                                );
                              }
                            )
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
        </section>
      )}

      {/* Barra Flutuante ao Selecionar Texto em Artigo no Caderno */}
      {selecaoPendente && (
        <div
          data-popover-grifo="true"
          onPointerDown={marcarInteracaoPopover}
          onTouchStart={marcarInteracaoPopover}
          onMouseDown={(e) => {
            e.preventDefault();
            marcarInteracaoPopover();
          }}
          style={{
            left: `${selecaoPendente.x}px`,
            top: `${selecaoPendente.y}px`,
            transform: selecaoPendente.acima
              ? 'translate(-50%, -100%)'
              : 'translate(-50%, 0)',
          }}
          className="print-hidden fixed z-50 flex w-max max-w-[calc(100vw-1rem)] flex-wrap items-center justify-center gap-1.5 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 shadow-2xl"
          role="toolbar"
          aria-label="Grifar ou anotar no caderno"
        >
          {cores.map((cor) => (
            <button
              key={cor.id}
              type="button"
              onClick={() => void aplicarGrifoNoCaderno(cor.id)}
              title={cor.significado ? `${cor.nome} — ${cor.significado}` : cor.nome}
              aria-label={`Grifar em ${cor.nome}`}
              style={{
                backgroundColor: cor.hexBg,
                borderColor: cor.hexBorder,
              }}
              className="h-8 w-8 rounded-full border transition-transform hover:scale-105 cursor-pointer"
            />
          ))}
          <div className="mx-0.5 h-5 w-px bg-[var(--border-hairline)]" />
          <button
            type="button"
            onClick={() => void iniciarNotaDeSelecaoNoCaderno()}
            className="inline-flex min-h-[34px] items-center gap-1 rounded-xl bg-[var(--accent-primary)] px-3 py-1.5 text-xs font-medium text-white hover:opacity-90 cursor-pointer whitespace-nowrap"
          >
            <MessageSquarePlus className="h-3.5 w-3.5" aria-hidden="true" />
            Anotar
          </button>
          <button
            type="button"
            onClick={() => setSelecaoPendente(null)}
            className="inline-flex h-8 w-8 items-center justify-center rounded-xl text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] cursor-pointer"
            aria-label="Fechar barra de grifo"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Popover ao Clicar em Grifo Existente dentro do Caderno */}
      {grifoPopover && cadernoAtivo && (
        <div
          data-popover-grifo="true"
          onPointerDown={marcarInteracaoPopover}
          onTouchStart={marcarInteracaoPopover}
          onMouseDown={(e) => {
            e.preventDefault();
            marcarInteracaoPopover();
          }}
          style={{
            left: `${grifoPopover.x}px`,
            top: `${grifoPopover.y}px`,
            transform: grifoPopover.acima
              ? 'translate(-50%, -100%)'
              : 'translate(-50%, 0)',
          }}
          className="print-hidden fixed z-50 flex w-max max-w-[calc(100vw-1rem)] flex-wrap items-center justify-center gap-1.5 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 shadow-2xl"
          role="toolbar"
          aria-label="Opções do grifo"
        >
          {cores.map((cor) => (
            <button
              key={cor.id}
              type="button"
              onClick={async () => {
                await alterarCorGrifo(grifoPopover.grifo.id, cor.id);
                setGrifoPopover(null);
              }}
              aria-label={`Trocar para ${cor.nome}`}
              style={{
                backgroundColor: cor.hexBg,
                borderColor: cor.hexBorder,
              }}
              className={`h-8 w-8 rounded-full border cursor-pointer ${
                grifoPopover.grifo.corId === cor.id ? 'ring-2 ring-[var(--accent-primary)]' : ''
              }`}
            />
          ))}
          <div className="mx-0.5 h-5 w-px bg-[var(--border-hairline)]" />
          <button
            type="button"
            onClick={() => {
              const g = grifoPopover.grifo;
              setNovaNotaArtigo({
                artigoId: g.artigoId,
                codigoId: g.codigoId,
                blocoId: g.blocoId,
                grifoId: g.id,
                inicio: g.inicio,
                fim: g.fim,
                trechoSelecionado: g.trecho,
                corId: g.corId,
              });
              setGrifoPopover(null);
            }}
            className="min-h-[34px] rounded-xl px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] cursor-pointer whitespace-nowrap"
          >
            Anotar
          </button>
          {(cadernoAtivo.grifoIds || []).includes(grifoPopover.grifo.id) && (
            <button
              type="button"
              onClick={async () => {
                await alternarGrifoEmColecao(cadernoAtivo.id, grifoPopover.grifo.id);
                setGrifoPopover(null);
              }}
              title="Desvincular deste caderno"
              aria-label="Desvincular deste caderno"
              className="inline-flex h-8 w-8 items-center justify-center rounded-xl text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
            >
              <Unlink className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={async () => {
              await removerGrifo(grifoPopover.grifo.id);
              setGrifoPopover(null);
            }}
            title="Excluir grifo"
            aria-label="Excluir grifo"
            className="inline-flex h-8 w-8 items-center justify-center rounded-xl text-red-600 hover:bg-red-50 dark:text-red-400 cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setGrifoPopover(null)}
            className="inline-flex h-8 w-8 items-center justify-center rounded-xl text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] cursor-pointer"
            aria-label="Fechar opções"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* MODAL: Novo Caderno */}
      {modalNovoAberto && (
        <div
          className="print-hidden fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Criar novo caderno específico"
        >
          <form
            onSubmit={handleCriarCaderno}
            className="w-full max-w-lg rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-[var(--text-primary)]">
                Criar caderno específico
              </h2>
              <button
                type="button"
                onClick={() => setModalNovoAberto(false)}
                className="rounded-lg p-1 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] cursor-pointer"
                aria-label="Fechar"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  Nome do caderno / disciplina
                </label>
                <input
                  type="text"
                  required
                  maxLength={200}
                  autoFocus
                  value={novoNome}
                  onChange={(e) => setNovoNome(e.target.value)}
                  placeholder="Ex.: Direito Penal — Parte Geral"
                  className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--accent-primary)]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  Descrição ou objetivo (opcional)
                </label>
                <input
                  type="text"
                  maxLength={1000}
                  value={novaDesc}
                  onChange={(e) => setNovaDesc(e.target.value)}
                  placeholder="Ex.: Artigos, súmulas e jurisprudência cobrados na banca"
                  className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--text-primary)] focus:outline-none"
                />
              </div>

              <div>
                <span className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                  Cor identificadora
                </span>
                <div className="flex flex-wrap gap-2">
                  {CORES_CADERNO_PADRAO.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setNovaCor(c.hex)}
                      title={c.nome}
                      aria-label={c.nome}
                      style={{ backgroundColor: c.hex }}
                      className={`h-7 w-7 rounded-full cursor-pointer transition-transform ${
                        novaCor === c.hex
                          ? 'ring-2 ring-offset-2 ring-[var(--accent-primary)] scale-105'
                          : 'opacity-80 hover:opacity-100'
                      }`}
                    />
                  ))}
                </div>
              </div>

              <div>
                <span className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                  Organização de grifos e notas
                </span>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => setNovoModoTodos(true)}
                    className={`rounded-lg border p-2.5 text-left cursor-pointer ${
                      novoModoTodos
                        ? 'border-[var(--accent-primary)] bg-[var(--bg-subtle)]'
                        : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)]'
                    }`}
                  >
                    <span className="block text-xs font-semibold text-[var(--text-primary)]">
                      Todas dos artigos
                    </span>
                    <span className="mt-0.5 block text-[11px] text-[var(--text-muted)]">
                      Traz automaticamente todos os grifos e notas dos artigos que você adicionar.
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setNovoModoTodos(false)}
                    className={`rounded-lg border p-2.5 text-left cursor-pointer ${
                      !novoModoTodos
                        ? 'border-[var(--accent-primary)] bg-[var(--bg-subtle)]'
                        : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)]'
                    }`}
                  >
                    <span className="block text-xs font-semibold text-[var(--text-primary)]">
                      Modo isolado
                    </span>
                    <span className="mt-0.5 block text-[11px] text-[var(--text-muted)]">
                      Mostra apenas grifos e anotações marcados especificamente para este caderno.
                    </span>
                  </button>
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setModalNovoAberto(false)}
                className="rounded-lg px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="rounded-lg bg-[var(--accent-primary)] px-4 py-1.5 text-xs font-medium text-white hover:opacity-90 cursor-pointer whitespace-nowrap"
              >
                Criar caderno
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: Adicionar Artigos ao Caderno */}
      {modalArtigosAberto && cadernoAtivo && (
        <div
          className="print-hidden fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Adicionar artigos ao caderno"
        >
          <div className="flex max-h-[85dvh] w-full max-w-2xl flex-col rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-[var(--border-hairline)] px-5 py-4">
              <div>
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  Adicionar artigos em “{cadernoAtivo.nome}”
                </h2>
                <p className="text-xs text-[var(--text-muted)]">
                  Selecione artigos de qualquer lei ou código importado na biblioteca.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalArtigosAberto(false)}
                className="rounded-lg p-1 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] cursor-pointer"
                aria-label="Fechar"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-2.5 border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4 sm:grid-cols-2">
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-[var(--text-muted)]"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={buscaArtigosModal}
                  onChange={(e) => setBuscaArtigosModal(e.target.value)}
                  placeholder="Buscar nº do artigo ou palavra…"
                  className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] py-1.5 pl-8 pr-3 text-xs text-[var(--text-primary)]"
                />
              </div>
              <select
                value={codigoFiltroModal}
                onChange={(e) => setCodigoFiltroModal(e.target.value)}
                aria-label="Filtrar por código"
                className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs text-[var(--text-primary)]"
              >
                <option value="todos">Todos os códigos</option>
                {codigos.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.sigla} — {c.nome}
                  </option>
                ))}
              </select>
            </div>

            <div className="touch-scroll flex-1 divide-y divide-[var(--border-hairline)] overflow-y-auto">
              {artigosModalFiltrados.length === 0 ? (
                <p className="p-8 text-center text-xs text-[var(--text-muted)]">
                  Nenhum artigo encontrado. Importe um código na Biblioteca ou ajuste sua busca.
                </p>
              ) : (
                artigosModalFiltrados.map((art) => {
                  const cod = mapaCodigos.get(art.codigoId);
                  const marcado = cadernoAtivo.artigoIds.includes(art.id);
                  return (
                    <label
                      key={art.id}
                      className="flex items-start gap-3 px-5 py-3 hover:bg-[var(--bg-canvas)] cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={marcado}
                        onChange={() => void alternarArtigoEmColecao(cadernoAtivo.id, art.id)}
                        className="mt-1 shrink-0"
                      />
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <p className="text-xs font-semibold text-[var(--text-primary)] font-mono-tabular">
                          {cod?.sigla || 'Doc'} · {formatarRotuloUnidade(art)}
                          {art.epigrafe && art.tipoUnidade !== 'secao'
                            ? ` — ${art.epigrafe}`
                            : ''}
                        </p>
                        <p className="text-xs text-[var(--text-muted)] line-clamp-2">
                          {art.textoIntegral}
                        </p>
                      </div>
                    </label>
                  );
                })
              )}
            </div>

            <div className="flex items-center justify-between border-t border-[var(--border-hairline)] px-5 py-3 bg-[var(--bg-canvas)]">
              <span className="text-xs font-mono-tabular text-[var(--text-muted)]">
                {cadernoAtivo.artigoIds.length} artigo(s) selecionado(s)
              </span>
              <button
                type="button"
                onClick={() => setModalArtigosAberto(false)}
                className="rounded-lg bg-[var(--accent-primary)] px-4 py-1.5 text-xs font-medium text-white cursor-pointer"
              >
                Concluir
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: Vincular Grifos e Anotações Existentes */}
      {modalMarcacoesAberto && cadernoAtivo && (
        <div
          className="print-hidden fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Vincular grifos e anotações ao caderno"
        >
          <div className="flex max-h-[85dvh] w-full max-w-2xl flex-col rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-[var(--border-hairline)] px-5 py-4">
              <div>
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  Vincular grifos e anotações em “{cadernoAtivo.nome}”
                </h2>
                <p className="text-xs text-[var(--text-muted)]">
                  Escolha marcações específicas de qualquer artigo para isolar neste caderno.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalMarcacoesAberto(false)}
                className="rounded-lg p-1 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] cursor-pointer"
                aria-label="Fechar"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex items-center gap-2 border-b border-[var(--border-hairline)] px-5 py-2.5">
              <button
                type="button"
                onClick={() => setAbaModalMarcacoes('grifos')}
                className={`rounded-lg px-3 py-1 text-xs font-medium cursor-pointer ${
                  abaModalMarcacoes === 'grifos'
                    ? 'bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                    : 'text-[var(--text-muted)]'
                }`}
              >
                Grifos ({grifos.length})
              </button>
              <button
                type="button"
                onClick={() => setAbaModalMarcacoes('anotacoes')}
                className={`rounded-lg px-3 py-1 text-xs font-medium cursor-pointer ${
                  abaModalMarcacoes === 'anotacoes'
                    ? 'bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                    : 'text-[var(--text-muted)]'
                }`}
              >
                Anotações de artigos ({anotacoes.length})
              </button>
            </div>

            <div className="grid grid-cols-1 gap-2.5 border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4 sm:grid-cols-2">
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-[var(--text-muted)]"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={buscaMarcacoesModal}
                  onChange={(e) => setBuscaMarcacoesModal(e.target.value)}
                  placeholder="Filtrar texto ou artigo…"
                  className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] py-1.5 pl-8 pr-3 text-xs text-[var(--text-primary)]"
                />
              </div>
              <select
                value={codigoMarcacoesModal}
                onChange={(e) => setCodigoMarcacoesModal(e.target.value)}
                aria-label="Filtrar marcações por código"
                className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs text-[var(--text-primary)]"
              >
                <option value="todos">Todos os códigos</option>
                {codigos.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.sigla} — {c.nome}
                  </option>
                ))}
              </select>
            </div>

            <div className="touch-scroll flex-1 divide-y divide-[var(--border-hairline)] overflow-y-auto">
              {abaModalMarcacoes === 'grifos' ? (
                grifosModalFiltrados.length === 0 ? (
                  <p className="p-8 text-center text-xs text-[var(--text-muted)]">
                    Nenhum grifo disponível com os filtros atuais.
                  </p>
                ) : (
                  grifosModalFiltrados.map((g) => {
                    const art = mapaArtigos.get(g.artigoId);
                    const cod = mapaCodigos.get(g.codigoId);
                    const cor = mapaCores.get(g.corId);
                    const marcado = (cadernoAtivo.grifoIds || []).includes(g.id);
                    return (
                      <label
                        key={g.id}
                        className="flex items-start gap-3 px-5 py-3 hover:bg-[var(--bg-canvas)] cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={marcado}
                          onChange={() =>
                            void alternarGrifoEmColecao(cadernoAtivo.id, g.id, g.artigoId)
                          }
                          className="mt-1 shrink-0"
                        />
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center gap-2 text-xs">
                            <span
                              className="h-2.5 w-2.5 rounded-xs shrink-0"
                              style={{ backgroundColor: cor?.hexBorder || '#eab308' }}
                            />
                            <span className="font-semibold text-[var(--text-primary)] font-mono-tabular">
                              {cod?.sigla || 'Doc'} ·{' '}
                              {art ? formatarRotuloUnidade(art, { curto: true }) : '?'}
                            </span>
                            <span className="text-[var(--text-muted)]">{cor?.nome || g.corId}</span>
                          </div>
                          <p className="text-xs text-[var(--text-secondary)] line-clamp-2">
                            “{g.trecho}”
                          </p>
                        </div>
                      </label>
                    );
                  })
                )
              ) : anotacoesModalFiltradas.length === 0 ? (
                <p className="p-8 text-center text-xs text-[var(--text-muted)]">
                  Nenhuma anotação disponível com os filtros atuais.
                </p>
              ) : (
                anotacoesModalFiltradas.map((n) => {
                  const art = mapaArtigos.get(n.artigoId);
                  const cod = mapaCodigos.get(n.codigoId);
                  const marcado = (cadernoAtivo.anotacaoIds || []).includes(n.id);
                  return (
                    <label
                      key={n.id}
                      className="flex items-start gap-3 px-5 py-3 hover:bg-[var(--bg-canvas)] cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={marcado}
                        onChange={() =>
                          void alternarAnotacaoEmColecao(cadernoAtivo.id, n.id, n.artigoId)
                        }
                        className="mt-1 shrink-0"
                      />
                      <div className="min-w-0 flex-1 space-y-1">
                        <p className="text-xs font-semibold text-[var(--text-primary)] font-mono-tabular">
                          {cod?.sigla || 'Doc'} ·{' '}
                          {art ? formatarRotuloUnidade(art, { curto: true }) : '?'}
                        </p>
                        {n.trechoSelecionado && (
                          <p className="text-[11px] italic text-[var(--text-muted)] line-clamp-1">
                            “{n.trechoSelecionado}”
                          </p>
                        )}
                        <p className="text-xs text-[var(--text-secondary)] line-clamp-2">
                          {n.conteudoTexto}
                        </p>
                      </div>
                    </label>
                  );
                })
              )}
            </div>

            <div className="flex items-center justify-between border-t border-[var(--border-hairline)] px-5 py-3 bg-[var(--bg-canvas)]">
              <span className="text-xs font-mono-tabular text-[var(--text-muted)]">
                {(cadernoAtivo.grifoIds || []).length} grifo(s) e{' '}
                {(cadernoAtivo.anotacaoIds || []).length} nota(s) vinculados
              </span>
              <button
                type="button"
                onClick={() => setModalMarcacoesAberto(false)}
                className="rounded-lg bg-[var(--accent-primary)] px-4 py-1.5 text-xs font-medium text-white cursor-pointer"
              >
                Concluir
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Exportar Caderno Específico */}
      {modalExportarAberto && cadernoAtivo && (
        <div className="print-hidden fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 sm:p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-2">
                  <span
                    className="h-3 w-3 shrink-0 rounded-xs"
                    style={{ backgroundColor: obterCorCadernoSegura(cadernoAtivo.cor) }}
                  />
                  <h2 className="truncate text-base font-semibold text-[var(--text-primary)]">
                    Exportar caderno
                  </h2>
                </div>
                <p className="truncate text-xs text-[var(--text-muted)]">
                  {cadernoAtivo.nome}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalExportarAberto(false)}
                className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] cursor-pointer"
                aria-label="Fechar"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div>
              <span className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                O que incluir na exportação
              </span>
              <div className="space-y-2">
                {(
                  [
                    {
                      id: 'caderno_completo',
                      titulo: 'Caderno completo (artigos, grifos e anotações)',
                      desc: 'Exporta todas as anotações próprias do caderno e todos os artigos selecionados.',
                    },
                    {
                      id: 'artigos_marcados_completos',
                      titulo: 'Somente artigos marcados completos',
                      desc: 'Exporta as anotações do caderno e o texto integral dos artigos com grifos ou notas.',
                    },
                    {
                      id: 'somente_esquematizado',
                      titulo: 'Somente o esquematizado (grifos e anotações)',
                      desc: 'Exporta as anotações do caderno, trechos grifados e notas vinculadas, sem texto não marcado.',
                    },
                  ] as const
                ).map((item) => {
                  const ativo = exportModoConteudo === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setExportModoConteudo(item.id)}
                      className={`w-full rounded-lg border px-3 py-2 text-left transition-colors cursor-pointer ${
                        ativo
                          ? 'border-[var(--accent-primary)] bg-[var(--bg-subtle)]'
                          : 'border-[var(--border-hairline)] hover:bg-[var(--bg-canvas)]'
                      }`}
                    >
                      <span className="block text-xs font-semibold text-[var(--text-primary)]">
                        {item.titulo}
                      </span>
                      <span className="mt-0.5 block text-[11px] leading-snug text-[var(--text-muted)]">
                        {item.desc}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <span className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                Organização
              </span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setExportAgrupamento('ordem_codigo')}
                  className={`rounded-lg border py-1.5 text-xs font-medium cursor-pointer ${
                    exportAgrupamento === 'ordem_codigo'
                      ? 'border-[var(--accent-primary)] bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                      : 'border-[var(--border-hairline)] text-[var(--text-secondary)]'
                  }`}
                >
                  Ordem do caderno
                </button>
                <button
                  type="button"
                  onClick={() => setExportAgrupamento('por_cor')}
                  className={`rounded-lg border py-1.5 text-xs font-medium cursor-pointer ${
                    exportAgrupamento === 'por_cor'
                      ? 'border-[var(--accent-primary)] bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                      : 'border-[var(--border-hairline)] text-[var(--text-secondary)]'
                  }`}
                >
                  Agrupar por cor
                </button>
              </div>
            </div>

            <div>
              <span className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                Formato do arquivo
              </span>
              <div className="grid grid-cols-3 gap-2">
                {(['pdf', 'docx', 'markdown'] as const).map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    onClick={() => setExportFormato(fmt)}
                    className={`rounded-lg border py-1.5 text-xs font-semibold uppercase cursor-pointer ${
                      exportFormato === fmt
                        ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-white'
                        : 'border-[var(--border-hairline)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {fmt === 'markdown' ? 'MD' : fmt}
                  </button>
                ))}
              </div>
            </div>

            {exportandoCaderno && (
              <div className="flex justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] py-3">
                <BookLoader
                  size="sm"
                  mostrarTexto
                  texto={`Gerando ${exportFormato === 'markdown' ? 'MD' : exportFormato.toUpperCase()}…`}
                />
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-hairline)] pt-3">
              <span className="text-xs font-mono-tabular text-[var(--text-muted)]">
                {dadosExportacaoCaderno?.artigosFiltrados.length || 0} artigo(s) ·{' '}
                {dadosExportacaoCaderno?.cadernoMeta?.notasLivres.length || 0} nota(s) própria(s)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setModalExportarAberto(false)}
                  className="rounded-lg px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={
                    !dadosExportacaoCaderno ||
                    exportandoCaderno ||
                    (dadosExportacaoCaderno.artigosFiltrados.length === 0 &&
                      (dadosExportacaoCaderno.cadernoMeta?.notasLivres.length ?? 0) === 0)
                  }
                  onClick={() => void handleExportarCaderno()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-4 py-1.5 text-xs font-medium text-white hover:opacity-90 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  {exportandoCaderno
                    ? 'Gerando…'
                    : `Baixar ${exportFormato === 'markdown' ? 'MD' : exportFormato.toUpperCase()}`}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
