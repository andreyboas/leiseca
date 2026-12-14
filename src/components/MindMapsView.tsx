import { useLiveQuery } from 'dexie-react-hooks';
import {
  ArrowLeft,
  ArrowLeftRight,
  BookOpen,
  Check,
  Copy,
  Download,
  FileText,
  GitBranch,
  LayoutGrid,
  Link2,
  Magnet,
  Maximize2,
  Network,
  Pencil,
  Plus,
  Redo2,
  Search,
  SlidersHorizontal,
  Tag as TagIcon,
  Trash2,
  Undo2,
  Unlink,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CarregandoPagina } from '@/src/components/BookLoader';
import { useNotificarConteudoPronto } from '@/src/contexts/InitialLoadContext';
import { db } from '@/src/db/database';
import { useLeiSecaStore } from '@/src/store/useLeiSecaStore';
import type {
  Artigo,
  ConexaoMapaMental,
  CorNoMapaMental,
  EstiloConexaoMapaMental,
  FormaNoMapaMental,
  MapaMental,
  NoMapaMental,
} from '@/src/types/domain';
import {
  calcularGeometriaConexao,
  CORES_NO_MAPA,
  criarMapaMentalModelo,
  estimarDimensoesNo,
  exportarMapaMentalComoPdf,
  exportarMapaMentalComoPng,
  FORMAS_NO_MAPA,
  gerarIdCurto,
  gerarMapaDeCodigo,
  obterEstiloCorNo,
  organizarLayoutMapaMental,
  sugerirPosicaoFilho,
} from '@/src/utils/mindMapHelpers';
import { obterClasseContainerPagina } from '@/src/utils/layoutClasses';
import { formatarDataBR, formatarRotuloUnidade, MAX_TAGS_USUARIO, obterCorTagSegura } from '@/src/utils/studyHelpers';

interface SnapshotMapa {
  nos: NoMapaMental[];
  conexoes: ConexaoMapaMental[];
}

export const MindMapsView: React.FC = () => {
  const {
    configuracao,
    mostrarToast,
    abrirArtigoNoLeitor,
    alternarTagMapaMental,
    definirAbaConfiguracoes,
    navegarPara,
  } = useLeiSecaStore();
  const tema = configuracao.preferencias.tema;

  const mapasRaw = useLiveQuery(
    () => db.mapasMentais.orderBy('atualizadoEm').reverse().toArray(),
    []
  );
  const codigosRaw = useLiveQuery(() => db.codigos.orderBy('ordem').toArray(), []);
  const tagsRaw = useLiveQuery(() => db.tags.orderBy('nome').toArray(), []);
  const mapas = mapasRaw || [];
  const codigos = codigosRaw || [];
  const tagsUsuario = tagsRaw || [];

  const [mapaAtivoId, setMapaAtivoId] = useState<string | null>(null);
  const [buscaLista, setBuscaLista] = useState('');
  const [filtroCodigoId, setFiltroCodigoId] = useState<string>('todos');
  const [filtroTag, setFiltroTag] = useState<string>('todas');
  const [tagMenuMapaId, setTagMenuMapaId] = useState<string | null>(null);
  const [tagMenuEditorAberto, setTagMenuEditorAberto] = useState(false);
  const [confirmarExclusaoMapaId, setConfirmarExclusaoMapaId] = useState<string | null>(null);

  // Modal de criação / geração a partir de código
  const [modalCriarAberto, setModalCriarAberto] = useState(false);
  const [tipoCriacao, setTipoCriacao] = useState<
    'em_branco' | 'estrutura_artigo' | 'de_codigo'
  >('estrutura_artigo');
  const [tituloNovoMapa, setTituloNovoMapa] = useState('');
  const [codigoNovoMapaId, setCodigoNovoMapaId] = useState('');
  const [gerandoMapa, setGerandoMapa] = useState(false);
  const [exportandoPdf, setExportandoPdf] = useState(false);

  // Estado de edição do mapa aberto
  const [mapaEdicao, setMapaEdicao] = useState<MapaMental | null>(null);
  const [historicoUndo, setHistoricoUndo] = useState<SnapshotMapa[]>([]);
  const [historicoRedo, setHistoricoRedo] = useState<SnapshotMapa[]>([]);
  const [noSelecionadoId, setNoSelecionadoId] = useState<string | null>(null);
  const [conexaoSelecionadaId, setConexaoSelecionadaId] = useState<string | null>(null);
  const [noEditandoInlineId, setNoEditandoInlineId] = useState<string | null>(null);
  const [textoInlineTemp, setTextoInlineTemp] = useState('');

  const [modoConectar, setModoConectar] = useState(false);
  const [origemConexaoId, setOrigemConexaoId] = useState<string | null>(null);
  const [pontoMouseMundo, setPontoMouseMundo] = useState<{ x: number; y: number } | null>(null);
  const [mostrarGrade, setMostrarGrade] = useState(true);
  const [alinharGrade, setAlinharGrade] = useState(true);
  const [inspetorAberto, setInspetorAberto] = useState(true);

  // Modal para vincular ou importar artigo da biblioteca
  const [modalArtigoAberto, setModalArtigoAberto] = useState<'vincular' | 'inserir_no' | null>(null);
  const [codigoModalId, setCodigoModalId] = useState<string>('');
  const [buscaArtigoModal, setBuscaArtigoModal] = useState('');

  const canvasRef = useRef<HTMLDivElement>(null);
  const mapaEdicaoRef = useRef<MapaMental | null>(null);
  mapaEdicaoRef.current = mapaEdicao;

  const persistirTimerRef = useRef<number | null>(null);

  const dragEstadoRef = useRef<
    | { tipo: 'pan'; startX: number; startY: number; origVx: number; origVy: number }
    | {
        tipo: 'no';
        noId: string;
        startX: number;
        startY: number;
        origX: number;
        origY: number;
        moveu: boolean;
        snapshotAntes: SnapshotMapa;
      }
    | null
  >(null);

  const mapaCodigos = useMemo(() => new Map(codigos.map((c) => [c.id, c])), [codigos]);
  const mapaTags = useMemo(
    () => new Map(tagsUsuario.map((t) => [t.nome.trim().toLowerCase(), t])),
    [tagsUsuario]
  );

  useEffect(() => {
    if (
      filtroTag !== 'todas' &&
      !tagsUsuario.some((t) => t.nome.toLowerCase() === filtroTag.toLowerCase())
    ) {
      setFiltroTag('todas');
    }
  }, [filtroTag, tagsUsuario]);

  useEffect(() => {
    if (!codigoNovoMapaId && codigos.length > 0) {
      setCodigoNovoMapaId(codigos[0].id);
    }
    if (!codigoModalId && codigos.length > 0) {
      setCodigoModalId(codigos[0].id);
    }
  }, [codigos, codigoNovoMapaId, codigoModalId]);

  const artigosModal =
    useLiveQuery(async () => {
      if (!modalArtigoAberto || !codigoModalId) return [];
      return db.artigos
        .where('[codigoId+ordem]')
        .between([codigoModalId, 0], [codigoModalId, Number.MAX_SAFE_INTEGER])
        .toArray();
    }, [modalArtigoAberto, codigoModalId]) || [];

  const artigosFiltradosModal = useMemo(() => {
    const q = buscaArtigoModal.trim().toLowerCase();
    if (!q) return artigosModal.slice(0, 60);
    return artigosModal
      .filter(
        (a) =>
          a.numero.toLowerCase().includes(q) ||
          (a.epigrafe || '').toLowerCase().includes(q) ||
          a.textoIntegral.toLowerCase().includes(q)
      )
      .slice(0, 60);
  }, [artigosModal, buscaArtigoModal]);

  const mapasFiltrados = useMemo(() => {
    const q = buscaLista.trim().toLowerCase();
    return mapas.filter((m) => {
      if (filtroCodigoId !== 'todos' && m.codigoId !== filtroCodigoId) return false;
      if (
        filtroTag !== 'todas' &&
        !(m.tags || []).some((t) => t.trim().toLowerCase() === filtroTag.toLowerCase())
      ) {
        return false;
      }
      if (!q) return true;
      return (
        m.titulo.toLowerCase().includes(q) ||
        (m.descricao || '').toLowerCase().includes(q) ||
        (m.tags || []).some((t) => t.toLowerCase().includes(q)) ||
        m.nos.some((n) => n.titulo.toLowerCase().includes(q))
      );
    });
  }, [mapas, buscaLista, filtroCodigoId, filtroTag]);

  const agendarPersistencia = useCallback((mapa: MapaMental) => {
    if (persistirTimerRef.current) {
      window.clearTimeout(persistirTimerRef.current);
    }
    persistirTimerRef.current = window.setTimeout(() => {
      void db.mapasMentais.put(mapa);
      persistirTimerRef.current = null;
    }, 240);
  }, []);

  useEffect(() => {
    return () => {
      if (persistirTimerRef.current) {
        window.clearTimeout(persistirTimerRef.current);
        if (mapaEdicaoRef.current) {
          void db.mapasMentais.put(mapaEdicaoRef.current);
        }
      }
    };
  }, []);

  const abrirMapa = useCallback(async (mapa: MapaMental) => {
    setMapaAtivoId(mapa.id);
    setMapaEdicao({
      ...mapa,
      viewport: mapa.viewport || { x: 0, y: 0, zoom: 1 },
    });
    setHistoricoUndo([]);
    setHistoricoRedo([]);
    setNoSelecionadoId(mapa.nos[0]?.id || null);
    setConexaoSelecionadaId(null);
    setNoEditandoInlineId(null);
    setModoConectar(false);
    setOrigemConexaoId(null);
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setInspetorAberto(false);
    } else {
      setInspetorAberto(true);
    }
  }, []);

  const voltarParaLista = useCallback(async () => {
    if (persistirTimerRef.current) {
      window.clearTimeout(persistirTimerRef.current);
      persistirTimerRef.current = null;
    }
    if (mapaEdicaoRef.current) {
      await db.mapasMentais.put(mapaEdicaoRef.current);
    }
    setMapaAtivoId(null);
    setMapaEdicao(null);
    setNoSelecionadoId(null);
    setConexaoSelecionadaId(null);
    setNoEditandoInlineId(null);
    setModoConectar(false);
    setOrigemConexaoId(null);
  }, []);

  const aplicarMudancaMapa = useCallback(
    (
      updater: (atual: MapaMental) => MapaMental,
      registrarHistorico = true
    ) => {
      setMapaEdicao((atual) => {
        if (!atual) return atual;
        if (registrarHistorico) {
          setHistoricoUndo((prev) => [
            ...prev.slice(-39),
            { nos: atual.nos, conexoes: atual.conexoes },
          ]);
          setHistoricoRedo([]);
        }
        const proximo = {
          ...updater(atual),
          atualizadoEm: Date.now(),
        };
        agendarPersistencia(proximo);
        return proximo;
      });
    },
    [agendarPersistencia]
  );

  const desfazer = useCallback(() => {
    if (!mapaEdicao || historicoUndo.length === 0) return;
    const anterior = historicoUndo[historicoUndo.length - 1];
    setHistoricoUndo((prev) => prev.slice(0, -1));
    setHistoricoRedo((prev) => [
      ...prev.slice(-39),
      { nos: mapaEdicao.nos, conexoes: mapaEdicao.conexoes },
    ]);
    const proximo: MapaMental = {
      ...mapaEdicao,
      nos: anterior.nos,
      conexoes: anterior.conexoes,
      atualizadoEm: Date.now(),
    };
    setMapaEdicao(proximo);
    agendarPersistencia(proximo);
  }, [agendarPersistencia, historicoUndo, mapaEdicao]);

  const refazer = useCallback(() => {
    if (!mapaEdicao || historicoRedo.length === 0) return;
    const seguinte = historicoRedo[historicoRedo.length - 1];
    setHistoricoRedo((prev) => prev.slice(0, -1));
    setHistoricoUndo((prev) => [
      ...prev.slice(-39),
      { nos: mapaEdicao.nos, conexoes: mapaEdicao.conexoes },
    ]);
    const proximo: MapaMental = {
      ...mapaEdicao,
      nos: seguinte.nos,
      conexoes: seguinte.conexoes,
      atualizadoEm: Date.now(),
    };
    setMapaEdicao(proximo);
    agendarPersistencia(proximo);
  }, [agendarPersistencia, historicoRedo, mapaEdicao]);

  const viewport = mapaEdicao?.viewport || { x: 0, y: 0, zoom: 1 };

  const atualizarViewport = useCallback(
    (novoViewport: { x: number; y: number; zoom: number }) => {
      setMapaEdicao((atual) => {
        if (!atual) return atual;
        const proximo = { ...atual, viewport: novoViewport };
        agendarPersistencia(proximo);
        return proximo;
      });
    },
    [agendarPersistencia]
  );

  const ajustarZoom = useCallback(
    (novoZoom: number, centroTela?: { x: number; y: number }) => {
      const zoomClamped = Math.max(0.35, Math.min(2.0, Number(novoZoom.toFixed(2))));
      const rect = canvasRef.current?.getBoundingClientRect();
      const cx = centroTela?.x ?? (rect ? rect.width / 2 : 400);
      const cy = centroTela?.y ?? (rect ? rect.height / 2 : 300);

      setMapaEdicao((atual) => {
        if (!atual) return atual;
        const vp = atual.viewport || { x: 0, y: 0, zoom: 1 };
        const fator = zoomClamped / vp.zoom;
        const nx = cx - (cx - vp.x) * fator;
        const ny = cy - (cy - vp.y) * fator;
        const proximo = {
          ...atual,
          viewport: { x: nx, y: ny, zoom: zoomClamped },
        };
        agendarPersistencia(proximo);
        return proximo;
      });
    },
    [agendarPersistencia]
  );

  const centralizarMapa = useCallback(() => {
    if (!mapaEdicao || mapaEdicao.nos.length === 0 || !canvasRef.current) return;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const n of mapaEdicao.nos) {
      const dim = estimarDimensoesNo(n);
      minX = Math.min(minX, n.x);
      minY = Math.min(minY, n.y);
      maxX = Math.max(maxX, n.x + dim.largura);
      maxY = Math.max(maxY, n.y + dim.altura);
    }
    const rect = canvasRef.current.getBoundingClientRect();
    const wConteudo = Math.max(100, maxX - minX);
    const hConteudo = Math.max(100, maxY - minY);
    const zoom = Math.max(
      0.4,
      Math.min(1.15, Math.min((rect.width - 80) / wConteudo, (rect.height - 80) / hConteudo))
    );
    const x = rect.width / 2 - ((minX + maxX) / 2) * zoom;
    const y = rect.height / 2 - ((minY + maxY) / 2) * zoom;
    atualizarViewport({ x, y, zoom: Number(zoom.toFixed(2)) });
  }, [atualizarViewport, mapaEdicao]);

  const criarNovoNoLivre = useCallback(
    (extras?: Partial<NoMapaMental>) => {
      if (!mapaEdicao) return;
      const rect = canvasRef.current?.getBoundingClientRect();
      const vp = mapaEdicao.viewport || { x: 0, y: 0, zoom: 1 };
      const centroMundoX = ((rect ? rect.width / 2 : 420) - vp.x) / vp.zoom - 105;
      const centroMundoY = ((rect ? rect.height / 2 : 280) - vp.y) / vp.zoom - 30;
      const offset = (mapaEdicao.nos.length % 5) * 24;
      const novo: NoMapaMental = {
        id: gerarIdCurto('no'),
        titulo: 'Novo tópico',
        x: Math.round(centroMundoX + offset),
        y: Math.round(centroMundoY + offset),
        largura: 210,
        cor: 'neutro',
        forma: 'cartao',
        tamanhoTexto: 'm',
        ...extras,
      };
      aplicarMudancaMapa((m) => ({ ...m, nos: [...m.nos, novo] }));
      setNoSelecionadoId(novo.id);
      setConexaoSelecionadaId(null);
      if (!extras?.titulo) {
        setNoEditandoInlineId(novo.id);
        setTextoInlineTemp(novo.titulo);
      }
    },
    [aplicarMudancaMapa, mapaEdicao]
  );

  const adicionarRamoFilho = useCallback(
    (paiId: string) => {
      if (!mapaEdicao) return;
      const pai = mapaEdicao.nos.find((n) => n.id === paiId);
      if (!pai) return;
      const pos = sugerirPosicaoFilho(mapaEdicao.nos, mapaEdicao.conexoes, pai);
      const novoNo: NoMapaMental = {
        id: gerarIdCurto('no'),
        titulo: 'Novo subtópico',
        x: pos.x,
        y: pos.y,
        largura: 210,
        cor: pai.cor === 'neutro' ? 'azul' : pai.cor,
        forma: 'cartao',
        tamanhoTexto: 'm',
      };
      const novaConexao: ConexaoMapaMental = {
        id: gerarIdCurto('con'),
        origemId: pai.id,
        destinoId: novoNo.id,
        estilo: 'solida',
      };
      aplicarMudancaMapa((m) => ({
        ...m,
        nos: [...m.nos, novoNo],
        conexoes: [...m.conexoes, novaConexao],
      }));
      setNoSelecionadoId(novoNo.id);
      setConexaoSelecionadaId(null);
      setNoEditandoInlineId(novoNo.id);
      setTextoInlineTemp(novoNo.titulo);
    },
    [aplicarMudancaMapa, mapaEdicao]
  );

  const adicionarIrmao = useCallback(
    (noId: string) => {
      if (!mapaEdicao) return;
      const entrada = mapaEdicao.conexoes.find((c) => c.destinoId === noId);
      if (entrada) {
        adicionarRamoFilho(entrada.origemId);
      } else {
        criarNovoNoLivre();
      }
    },
    [adicionarRamoFilho, criarNovoNoLivre, mapaEdicao]
  );

  const conectarNos = useCallback(
    (origemId: string, destinoId: string) => {
      if (origemId === destinoId) return;
      aplicarMudancaMapa((m) => {
        const jaExiste = m.conexoes.some(
          (c) =>
            (c.origemId === origemId && c.destinoId === destinoId) ||
            (c.origemId === destinoId && c.destinoId === origemId)
        );
        if (jaExiste) return m;
        return {
          ...m,
          conexoes: [
            ...m.conexoes,
            {
              id: gerarIdCurto('con'),
              origemId,
              destinoId,
              estilo: 'solida',
            },
          ],
        };
      });
    },
    [aplicarMudancaMapa]
  );

  const removerSelecionado = useCallback(() => {
    if (!mapaEdicao) return;
    if (noSelecionadoId) {
      aplicarMudancaMapa((m) => ({
        ...m,
        nos: m.nos.filter((n) => n.id !== noSelecionadoId),
        conexoes: m.conexoes.filter(
          (c) => c.origemId !== noSelecionadoId && c.destinoId !== noSelecionadoId
        ),
      }));
      setNoSelecionadoId(null);
    } else if (conexaoSelecionadaId) {
      aplicarMudancaMapa((m) => ({
        ...m,
        conexoes: m.conexoes.filter((c) => c.id !== conexaoSelecionadaId),
      }));
      setConexaoSelecionadaId(null);
    }
  }, [aplicarMudancaMapa, conexaoSelecionadaId, mapaEdicao, noSelecionadoId]);

  // Atalhos de teclado no estúdio de mapa mental
  useEffect(() => {
    if (!mapaEdicao) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      const emInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        if (emInput) return;
        e.preventDefault();
        if (e.shiftKey) refazer();
        else desfazer();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        if (emInput) return;
        e.preventDefault();
        refazer();
        return;
      }

      if (e.key === 'Escape') {
        setModoConectar(false);
        setOrigemConexaoId(null);
        setNoEditandoInlineId(null);
        return;
      }

      if (emInput || noEditandoInlineId) return;

      if (e.key === 'Tab' && noSelecionadoId) {
        e.preventDefault();
        adicionarRamoFilho(noSelecionadoId);
      } else if (e.key === 'Enter' && noSelecionadoId) {
        e.preventDefault();
        adicionarIrmao(noSelecionadoId);
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && (noSelecionadoId || conexaoSelecionadaId)) {
        e.preventDefault();
        removerSelecionado();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    adicionarIrmao,
    adicionarRamoFilho,
    conexaoSelecionadaId,
    desfazer,
    mapaEdicao,
    noEditandoInlineId,
    noSelecionadoId,
    refazer,
    removerSelecionado,
  ]);

  const handleCriarMapa = async () => {
    setGerandoMapa(true);
    try {
      let novo: MapaMental;
      if (tipoCriacao === 'de_codigo') {
        const cod = codigos.find((c) => c.id === codigoNovoMapaId);
        if (!cod) {
          mostrarToast('Selecione um código importado para gerar o mapa.', 'erro');
          return;
        }
        const [arts, grfs, nots] = await Promise.all([
          db.artigos
            .where('[codigoId+ordem]')
            .between([cod.id, 0], [cod.id, Number.MAX_SAFE_INTEGER])
            .toArray(),
          db.grifos.where('codigoId').equals(cod.id).toArray(),
          db.anotacoes.where('codigoId').equals(cod.id).toArray(),
        ]);
        novo = gerarMapaDeCodigo(cod, arts, grfs, nots);
        if (tituloNovoMapa.trim()) {
          novo.titulo = tituloNovoMapa.trim();
        }
      } else {
        novo = criarMapaMentalModelo(
          tipoCriacao,
          tituloNovoMapa.trim() || undefined,
          codigoNovoMapaId || undefined
        );
      }

      await db.mapasMentais.put(novo);
      setModalCriarAberto(false);
      setTituloNovoMapa('');
      await abrirMapa(novo);
      mostrarToast('Mapa mental criado.', 'sucesso');
    } catch {
      mostrarToast('Não foi possível criar o mapa mental.', 'erro');
    } finally {
      setGerandoMapa(false);
    }
  };

  const handleDuplicarMapa = async (mapa: MapaMental) => {
    const agora = Date.now();
    const copia: MapaMental = {
      ...mapa,
      id: gerarIdCurto('mapa'),
      titulo: `${mapa.titulo} (Cópia)`,
      nos: mapa.nos.map((n) => ({ ...n })),
      conexoes: mapa.conexoes.map((c) => ({ ...c })),
      criadoEm: agora,
      atualizadoEm: agora,
    };
    await db.mapasMentais.put(copia);
    mostrarToast('Mapa mental duplicado.', 'sucesso');
  };

  const handleExcluirMapa = async (id: string) => {
    await db.mapasMentais.delete(id);
    setConfirmarExclusaoMapaId(null);
    if (mapaAtivoId === id) {
      setMapaAtivoId(null);
      setMapaEdicao(null);
    }
    mostrarToast('Mapa mental excluído.', 'sucesso');
  };

  const noSelecionado = useMemo(
    () => mapaEdicao?.nos.find((n) => n.id === noSelecionadoId) || null,
    [mapaEdicao, noSelecionadoId]
  );

  const conexaoSelecionada = useMemo(
    () => mapaEdicao?.conexoes.find((c) => c.id === conexaoSelecionadaId) || null,
    [mapaEdicao, conexaoSelecionadaId]
  );

  const atualizarNoSelecionado = (patch: Partial<NoMapaMental>) => {
    if (!noSelecionadoId) return;
    aplicarMudancaMapa((m) => ({
      ...m,
      nos: m.nos.map((n) => (n.id === noSelecionadoId ? { ...n, ...patch } : n)),
    }));
  };

  const atualizarConexaoSelecionada = (patch: Partial<ConexaoMapaMental>) => {
    if (!conexaoSelecionadaId) return;
    aplicarMudancaMapa((m) => ({
      ...m,
      conexoes: m.conexoes.map((c) => (c.id === conexaoSelecionadaId ? { ...c, ...patch } : c)),
    }));
  };

  const confirmarEdicaoInline = () => {
    if (!noEditandoInlineId) return;
    const limpo = textoInlineTemp.trim();
    if (limpo) {
      aplicarMudancaMapa((m) => ({
        ...m,
        nos: m.nos.map((n) =>
          n.id === noEditandoInlineId ? { ...n, titulo: limpo } : n
        ),
      }));
    }
    setNoEditandoInlineId(null);
  };

  const handleSelecionarArtigoModal = (art: Artigo) => {
    const cod = mapaCodigos.get(art.codigoId);
    const rotulo = `${cod?.sigla || 'Lei'} · ${formatarRotuloUnidade(art, { curto: true })}`;

    if (modalArtigoAberto === 'vincular' && noSelecionadoId) {
      atualizarNoSelecionado({
        artigoId: art.id,
        codigoId: art.codigoId,
        artigoRotulo: rotulo,
      });
      mostrarToast(`Artigo vinculado: ${rotulo}`, 'sucesso');
    } else if (modalArtigoAberto === 'inserir_no') {
      const tituloNo = `${formatarRotuloUnidade(art, { curto: true })}${
        art.epigrafe ? ` — ${art.epigrafe}` : ''
      }`;
      const resumo = art.blocos[0]?.texto || art.textoIntegral;
      criarNovoNoLivre({
        titulo: tituloNo,
        notas: resumo.length > 160 ? `${resumo.slice(0, 157)}…` : resumo,
        cor: 'azul',
        forma: 'cartao',
        artigoId: art.id,
        codigoId: art.codigoId,
        artigoRotulo: rotulo,
      });
      if (noSelecionadoId && mapaEdicao) {
        // Caso o usuário queira ligar manualmente depois, o novo nó já aparece selecionado
      }
      mostrarToast(`Nó inserido: ${rotulo}`, 'sucesso');
    }
    setModalArtigoAberto(null);
    setBuscaArtigoModal('');
  };

  // Manipuladores de ponteiro no canvas (Pan, Drag de Nó e Conectar)
  const telaParaMundo = (clientX: number, clientY: number) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return {
      x: (clientX - rect.left - viewport.x) / viewport.zoom,
      y: (clientY - rect.top - viewport.y) / viewport.zoom,
    };
  };

  const handlePointerDownCanvas = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget && !(e.target as HTMLElement).dataset.canvasBg) {
      return;
    }
    setNoSelecionadoId(null);
    setConexaoSelecionadaId(null);
    if (noEditandoInlineId) confirmarEdicaoInline();

    dragEstadoRef.current = {
      tipo: 'pan',
      startX: e.clientX,
      startY: e.clientY,
      origVx: viewport.x,
      origVy: viewport.y,
    };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handlePointerMoveCanvas = (e: React.PointerEvent<HTMLDivElement>) => {
    if (modoConectar && origemConexaoId) {
      setPontoMouseMundo(telaParaMundo(e.clientX, e.clientY));
    }

    const drag = dragEstadoRef.current;
    if (!drag || !mapaEdicao) return;

    if (drag.tipo === 'pan') {
      const dx = e.clientX - drag.startX;
      const dy = e.clientY - drag.startY;
      setMapaEdicao((atual) =>
        atual
          ? {
              ...atual,
              viewport: {
                ...viewport,
                x: drag.origVx + dx,
                y: drag.origVy + dy,
              },
            }
          : atual
      );
      return;
    }

    if (drag.tipo === 'no') {
      const dx = (e.clientX - drag.startX) / viewport.zoom;
      const dy = (e.clientY - drag.startY) / viewport.zoom;
      if (Math.hypot(dx, dy) > 3) {
        drag.moveu = true;
      }
      let nx = drag.origX + dx;
      let ny = drag.origY + dy;
      if (alinharGrade) {
        nx = Math.round(nx / 16) * 16;
        ny = Math.round(ny / 16) * 16;
      } else {
        nx = Math.round(nx);
        ny = Math.round(ny);
      }
      setMapaEdicao((atual) =>
        atual
          ? {
              ...atual,
              nos: atual.nos.map((n) => (n.id === drag.noId ? { ...n, x: nx, y: ny } : n)),
            }
          : atual
      );
    }
  };

  const handlePointerUpCanvas = () => {
    const drag = dragEstadoRef.current;
    dragEstadoRef.current = null;
    if (!drag || !mapaEdicaoRef.current) return;

    if (drag.tipo === 'pan') {
      agendarPersistencia(mapaEdicaoRef.current);
      return;
    }

    if (drag.tipo === 'no' && drag.moveu) {
      setHistoricoUndo((prev) => [...prev.slice(-39), drag.snapshotAntes]);
      setHistoricoRedo([]);
      const atualizado = { ...mapaEdicaoRef.current, atualizadoEm: Date.now() };
      setMapaEdicao(atualizado);
      agendarPersistencia(atualizado);
    }
  };

  const handleWheelCanvas = (e: React.WheelEvent<HTMLDivElement>) => {
    if (e.ctrlKey || e.metaKey || Math.abs(e.deltaY) > 0) {
      e.preventDefault();
      const rect = canvasRef.current?.getBoundingClientRect();
      const fator = e.deltaY < 0 ? 1.08 : 0.92;
      ajustarZoom(
        viewport.zoom * fator,
        rect ? { x: e.clientX - rect.left, y: e.clientY - rect.top } : undefined
      );
    }
  };

  const carregandoMapas =
    !mapaEdicao &&
    (mapasRaw === undefined || codigosRaw === undefined || tagsRaw === undefined);

  useNotificarConteudoPronto(carregandoMapas);

  // =========================================================================
  // MODO 1: GALERIA DE MAPAS MENTAIS
  // =========================================================================
  if (!mapaEdicao) {
    if (mapasRaw === undefined || codigosRaw === undefined || tagsRaw === undefined) {
      return <CarregandoPagina texto="Carregando mapas mentais…" />;
    }

    return (
      <div className={obterClasseContainerPagina('space-y-6')}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
              Mapas Mentais
            </h1>
            <p className="mt-1 text-sm text-[var(--text-muted)]">
              Crie, edite e monte esquemas livres conectando ideias, prazos, exceções e artigos da sua biblioteca.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {codigos.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setTipoCriacao('de_codigo');
                  setTituloNovoMapa('');
                  setModalCriarAberto(true);
                }}
                className="inline-flex items-center gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-2 text-xs sm:text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] whitespace-nowrap cursor-pointer"
              >
                <BookOpen className="h-4 w-4" aria-hidden="true" />
                Gerar de um código
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setTipoCriacao('estrutura_artigo');
                setTituloNovoMapa('');
                setModalCriarAberto(true);
              }}
              className="inline-flex items-center gap-2 rounded-lg bg-[var(--accent-primary)] px-4 py-2 text-xs sm:text-sm font-medium text-white hover:opacity-90 whitespace-nowrap cursor-pointer"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Novo mapa mental
            </button>
          </div>
        </div>

        {/* Barra de busca e filtro */}
        <div className="flex flex-col sm:flex-row flex-wrap gap-3">
          <div className="relative flex-1 min-w-[220px]">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
              aria-hidden="true"
            />
            <input
              type="text"
              value={buscaLista}
              onChange={(e) => setBuscaLista(e.target.value)}
              placeholder="Buscar mapa mental por título, tópico ou tag..."
              className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] py-2 pl-9 pr-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)]/30"
            />
          </div>
          {codigos.length > 0 && (
            <select
              value={filtroCodigoId}
              onChange={(e) => setFiltroCodigoId(e.target.value)}
              aria-label="Filtrar mapas por código"
              className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)]"
            >
              <option value="todos">Todos os códigos</option>
              {codigos.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.sigla} — {c.nome}
                </option>
              ))}
            </select>
          )}
          <select
            value={filtroTag}
            onChange={(e) => setFiltroTag(e.target.value)}
            aria-label="Filtrar mapas por tag"
            className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)]"
          >
            <option value="todas">Todas as tags</option>
            {tagsUsuario.map((t) => (
              <option key={t.id} value={t.nome}>
                #{t.nome}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => {
              definirAbaConfiguracoes('tags');
              navegarPara('configuracoes');
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer shrink-0"
          >
            <TagIcon className="h-3.5 w-3.5" aria-hidden="true" />
            Gerenciar tags ({tagsUsuario.length}/{MAX_TAGS_USUARIO})
          </button>
        </div>

        {/* Lista / Estado Vazio */}
        {mapasFiltrados.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[var(--border-hairline)] bg-[var(--bg-surface)] p-8 sm:p-12 text-center space-y-4">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[var(--bg-subtle)] text-[var(--accent-primary)]">
              <Network className="h-6 w-6" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-[var(--text-primary)]">
                {mapas.length === 0
                  ? 'Nenhum mapa mental criado ainda'
                  : 'Nenhum mapa corresponde à sua busca'}
              </h2>
              <p className="mx-auto max-w-md text-xs sm:text-sm text-[var(--text-muted)]">
                Monte livremente seus próprios esquemas visuais arrastando blocos, ligando conceitos e vinculando artigos da legislação.
              </p>
            </div>
            <div className="flex flex-wrap justify-center gap-2 pt-2">
              <button
                type="button"
                onClick={async () => {
                  const mapa = criarMapaMentalModelo('em_branco');
                  await db.mapasMentais.put(mapa);
                  await abrirMapa(mapa);
                }}
                className="inline-flex items-center gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-4 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Começar em branco
              </button>
              <button
                type="button"
                onClick={async () => {
                  const mapa = criarMapaMentalModelo('estrutura_artigo');
                  await db.mapasMentais.put(mapa);
                  await abrirMapa(mapa);
                }}
                className="inline-flex items-center gap-2 rounded-lg bg-[var(--accent-primary)] px-4 py-2 text-xs font-medium text-white hover:opacity-90 cursor-pointer"
              >
                <GitBranch className="h-3.5 w-3.5" aria-hidden="true" />
                Usar modelo jurídico
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
            {mapasFiltrados.map((mapa) => {
              const cod = mapa.codigoId ? mapaCodigos.get(mapa.codigoId) : null;
              const tagsMapa = Array.isArray(mapa.tags) ? mapa.tags : [];
              const editandoTagsMapa = tagMenuMapaId === mapa.id;
              return (
                <div
                  key={mapa.id}
                  className="flex flex-col justify-between rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 transition-colors hover:border-[var(--accent-primary)]/40"
                >
                  <div className="space-y-2">
                    <button
                      type="button"
                      onClick={() => void abrirMapa(mapa)}
                      className="block w-full text-left cursor-pointer group"
                    >
                      <h2 className="text-base font-semibold text-[var(--text-primary)] group-hover:text-[var(--accent-primary)] transition-colors line-clamp-1">
                        {mapa.titulo}
                      </h2>
                    </button>
                    {mapa.descricao && (
                      <p className="text-xs leading-relaxed text-[var(--text-secondary)] line-clamp-2">
                        {mapa.descricao}
                      </p>
                    )}
                    <p className="text-xs text-[var(--text-muted)] tabular-nums">
                      {mapa.nos.length} {mapa.nos.length === 1 ? 'nó' : 'nós'}
                      {' · '}
                      {mapa.conexoes.length} {mapa.conexoes.length === 1 ? 'ligação' : 'ligações'}
                      {cod ? ` · ${cod.sigla}` : ''}
                      {' · '}
                      {formatarDataBR(mapa.atualizadoEm)}
                    </p>
                    {tagsMapa.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        {tagsMapa.map((nomeTag) => {
                          const tagInfo = mapaTags.get(nomeTag.trim().toLowerCase());
                          return (
                            <span
                              key={nomeTag}
                              className="inline-flex items-center gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]"
                            >
                              <span
                                className="h-1.5 w-1.5 rounded-full shrink-0"
                                style={{ backgroundColor: obterCorTagSegura(tagInfo?.cor) }}
                              />
                              #{nomeTag}
                            </span>
                          );
                        })}
                      </div>
                    )}

                    {editandoTagsMapa && (
                      <div className="mt-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-2.5 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                            Tags do mapa
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              definirAbaConfiguracoes('tags');
                              navegarPara('configuracoes');
                            }}
                            className="text-[11px] font-medium text-[var(--accent-primary)] hover:underline cursor-pointer"
                          >
                            Gerenciar ({tagsUsuario.length}/{MAX_TAGS_USUARIO})
                          </button>
                        </div>
                        {tagsUsuario.length === 0 ? (
                          <p className="text-[11px] text-[var(--text-muted)]">
                            Crie até {MAX_TAGS_USUARIO} tags nas Configurações para vincular aqui.
                          </p>
                        ) : (
                          <div className="flex flex-wrap gap-1.5">
                            {tagsUsuario.map((tGer) => {
                              const ativa = tagsMapa.some(
                                (t) => t.trim().toLowerCase() === tGer.nome.trim().toLowerCase()
                              );
                              return (
                                <button
                                  key={tGer.id}
                                  type="button"
                                  onClick={() => void alternarTagMapaMental(mapa.id, tGer.nome)}
                                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs transition-colors cursor-pointer ${
                                    ativa
                                      ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)]/10 font-medium text-[var(--text-primary)]'
                                      : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
                                  }`}
                                >
                                  <span
                                    className="h-2 w-2 rounded-full shrink-0"
                                    style={{ backgroundColor: obterCorTagSegura(tGer.cor) }}
                                  />
                                  <span>#{tGer.nome}</span>
                                  {ativa && (
                                    <Check className="h-3 w-3 text-[var(--accent-primary)]" aria-hidden="true" />
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="mt-4 flex items-center justify-between gap-2 border-t border-[var(--border-hairline)] pt-3">
                    <button
                      type="button"
                      onClick={() => void abrirMapa(mapa)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--bg-subtle)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--accent-primary)] hover:text-white transition-colors cursor-pointer"
                    >
                      Abrir editor
                    </button>

                    {confirmarExclusaoMapaId === mapa.id ? (
                      <div className="flex items-center gap-1.5 text-xs">
                        <button
                          type="button"
                          onClick={() => void handleExcluirMapa(mapa.id)}
                          className="rounded-md bg-red-600 px-2.5 py-1 font-medium text-white cursor-pointer"
                        >
                          Excluir
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmarExclusaoMapaId(null)}
                          className="rounded-md px-2 py-1 text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
                        >
                          Cancelar
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            setTagMenuMapaId(editandoTagsMapa ? null : mapa.id)
                          }
                          title="Salvar tags neste mapa"
                          aria-label={`Tags de ${mapa.titulo}`}
                          aria-expanded={editandoTagsMapa}
                          className={`inline-flex h-8 w-8 items-center justify-center rounded-lg cursor-pointer ${
                            editandoTagsMapa || tagsMapa.length > 0
                              ? 'text-[var(--accent-primary)] bg-[var(--bg-subtle)]'
                              : 'text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          <TagIcon className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={exportandoPdf || mapa.nos.length === 0}
                          onClick={async () => {
                            try {
                              setExportandoPdf(true);
                              await exportarMapaMentalComoPdf(mapa);
                              mostrarToast('PDF em paisagem gerado com sucesso.', 'sucesso');
                            } catch {
                              mostrarToast('Não foi possível gerar o PDF deste mapa.', 'erro');
                            } finally {
                              setExportandoPdf(false);
                            }
                          }}
                          title="Exportar mapa em PDF (paisagem)"
                          aria-label={`Exportar ${mapa.titulo} em PDF`}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                        >
                          <FileText className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDuplicarMapa(mapa)}
                          title="Duplicar mapa"
                          aria-label={`Duplicar ${mapa.titulo}`}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer"
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmarExclusaoMapaId(mapa.id)}
                          title="Excluir mapa"
                          aria-label={`Excluir ${mapa.titulo}`}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-red-500/10 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Modal Criar Novo Mapa */}
        {modalCriarAberto && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Criar mapa mental"
          >
            <div className="w-full max-w-lg rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 shadow-2xl space-y-5">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-semibold text-[var(--text-primary)]">
                  Novo Mapa Mental
                </h2>
                <button
                  type="button"
                  onClick={() => setModalCriarAberto(false)}
                  aria-label="Fechar"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                    Modo de criação
                  </label>
                  <div className="grid grid-cols-1 gap-2">
                    {[
                      {
                        id: 'em_branco' as const,
                        titulo: 'Em branco (livre)',
                        desc: 'Comece com um nó central e monte seus ramos como preferir.',
                      },
                      {
                        id: 'estrutura_artigo' as const,
                        titulo: 'Modelo jurídico esquematizado',
                        desc: 'Já traz blocos para Regra Geral, Requisitos, Exceções, Prazos e Jurisprudência.',
                      },
                      ...(codigos.length > 0
                        ? [
                            {
                              id: 'de_codigo' as const,
                              titulo: 'Gerar a partir de um código da biblioteca',
                              desc: 'Cria nós ligados aos artigos marcados/anotados do código escolhido.',
                            },
                          ]
                        : []),
                    ].map((op) => (
                      <button
                        key={op.id}
                        type="button"
                        onClick={() => setTipoCriacao(op.id)}
                        className={`rounded-lg border p-3 text-left transition-colors cursor-pointer ${
                          tipoCriacao === op.id
                            ? 'border-[var(--accent-primary)] bg-[var(--bg-subtle)]'
                            : 'border-[var(--border-hairline)] hover:bg-[var(--bg-canvas)]'
                        }`}
                      >
                        <span className="block text-xs font-semibold text-[var(--text-primary)]">
                          {op.titulo}
                        </span>
                        <span className="mt-0.5 block text-[11px] text-[var(--text-muted)]">
                          {op.desc}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                    Título do mapa {tipoCriacao === 'de_codigo' ? '(opcional)' : ''}
                  </label>
                  <input
                    type="text"
                    value={tituloNovoMapa}
                    onChange={(e) => setTituloNovoMapa(e.target.value)}
                    placeholder={
                      tipoCriacao === 'de_codigo'
                        ? 'Ex.: Resumo de Direito Penal'
                        : 'Ex.: Controle de Constitucionalidade'
                    }
                    className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)]"
                  />
                </div>

                {codigos.length > 0 && (
                  <div>
                    <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                      {tipoCriacao === 'de_codigo'
                        ? 'Código de origem'
                        : 'Vincular a um código (opcional)'}
                    </label>
                    <select
                      value={codigoNovoMapaId}
                      onChange={(e) => setCodigoNovoMapaId(e.target.value)}
                      className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)]"
                    >
                      {tipoCriacao !== 'de_codigo' && (
                        <option value="">Sem código vinculado</option>
                      )}
                      {codigos.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.sigla} — {c.nome}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalCriarAberto(false)}
                  className="rounded-lg border border-[var(--border-hairline)] px-4 py-2 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={gerandoMapa}
                  onClick={() => void handleCriarMapa()}
                  className="rounded-lg bg-[var(--accent-primary)] px-4 py-2 text-xs font-medium text-white hover:opacity-90 disabled:opacity-50 cursor-pointer"
                >
                  {gerandoMapa ? 'Criando…' : 'Criar e abrir'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // MODO 2: ESTÚDIO INTERATIVO DO MAPA MENTAL
  // =========================================================================
  const mapaNosLookup = new Map(mapaEdicao.nos.map((n) => [n.id, n]));
  const origemMouse = origemConexaoId ? mapaNosLookup.get(origemConexaoId) : null;

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[var(--bg-canvas)]">
      {/* Barra superior de ferramentas */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 sm:px-4">
        <div className="flex items-center gap-2 min-w-0 flex-1 sm:flex-initial">
          <button
            type="button"
            onClick={() => void voltarParaLista()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Mapas
          </button>

          <input
            type="text"
            value={mapaEdicao.titulo}
            onChange={(e) =>
              aplicarMudancaMapa((m) => ({ ...m, titulo: e.target.value }), false)
            }
            aria-label="Título do mapa mental"
            className="min-w-[140px] max-w-[240px] truncate rounded-md border border-transparent bg-transparent px-2 py-1 text-sm font-semibold text-[var(--text-primary)] hover:border-[var(--border-hairline)] focus:border-[var(--accent-primary)] focus:bg-[var(--bg-canvas)] focus:outline-none"
          />

          <div className="relative shrink-0">
            <button
              type="button"
              onClick={() => setTagMenuEditorAberto((v) => !v)}
              title="Tags do mapa mental"
              aria-expanded={tagMenuEditorAberto}
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium cursor-pointer ${
                tagMenuEditorAberto || (mapaEdicao.tags?.length || 0) > 0
                  ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)]/10 text-[var(--text-primary)]'
                  : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
              }`}
            >
              <TagIcon className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Tags</span>
              {(mapaEdicao.tags?.length || 0) > 0 && (
                <span className="font-mono-tabular text-[11px] text-[var(--accent-primary)]">
                  ({mapaEdicao.tags?.length})
                </span>
              )}
            </button>

            {tagMenuEditorAberto && (
              <div className="absolute left-0 top-full z-30 mt-1.5 w-64 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3 shadow-xl space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[var(--text-primary)]">
                    Tags deste mapa
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setTagMenuEditorAberto(false);
                      definirAbaConfiguracoes('tags');
                      navegarPara('configuracoes');
                    }}
                    className="text-[11px] font-medium text-[var(--accent-primary)] hover:underline cursor-pointer"
                  >
                    Gerenciar ({tagsUsuario.length}/{MAX_TAGS_USUARIO})
                  </button>
                </div>

                {tagsUsuario.length === 0 ? (
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Nenhuma tag criada ainda. Crie até {MAX_TAGS_USUARIO} tags nas Configurações.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {tagsUsuario.map((tGer) => {
                      const atuais = Array.isArray(mapaEdicao.tags) ? mapaEdicao.tags : [];
                      const ativa = atuais.some(
                        (t) => t.trim().toLowerCase() === tGer.nome.trim().toLowerCase()
                      );
                      return (
                        <button
                          key={tGer.id}
                          type="button"
                          onClick={() => {
                            aplicarMudancaMapa((m) => {
                              const prevTags = Array.isArray(m.tags) ? m.tags : [];
                              const jaTem = prevTags.some(
                                (t) => t.trim().toLowerCase() === tGer.nome.trim().toLowerCase()
                              );
                              const nextTags = jaTem
                                ? prevTags.filter(
                                    (t) => t.trim().toLowerCase() !== tGer.nome.trim().toLowerCase()
                                  )
                                : [...prevTags, tGer.nome].slice(0, MAX_TAGS_USUARIO);
                              return { ...m, tags: nextTags };
                            }, false);
                          }}
                          className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs transition-colors cursor-pointer ${
                            ativa
                              ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)]/10 font-medium text-[var(--text-primary)]'
                              : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
                          }`}
                        >
                          <span
                            className="h-2 w-2 rounded-full shrink-0"
                            style={{ backgroundColor: obterCorTagSegura(tGer.cor) }}
                          />
                          <span>#{tGer.nome}</span>
                          {ativa && (
                            <Check className="h-3 w-3 text-[var(--accent-primary)]" aria-hidden="true" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Ferramentas centrais de construção */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => criarNovoNoLivre()}
            className="inline-flex items-center gap-1 rounded-lg bg-[var(--accent-primary)] px-2.5 py-1.5 text-xs font-medium text-white hover:opacity-90 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            Nó
          </button>

          <button
            type="button"
            disabled={!noSelecionadoId}
            onClick={() => noSelecionadoId && adicionarRamoFilho(noSelecionadoId)}
            title="Adicionar ramo ligado ao nó selecionado (Tab)"
            className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
          >
            <GitBranch className="h-3.5 w-3.5" aria-hidden="true" />
            Ramo
          </button>

          <button
            type="button"
            onClick={() => {
              const proximo = !modoConectar;
              setModoConectar(proximo);
              setOrigemConexaoId(proximo && noSelecionadoId ? noSelecionadoId : null);
            }}
            title="Conectar dois nós clicando na origem e depois no destino"
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
              modoConectar
                ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)]/15 text-[var(--accent-primary)]'
                : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]'
            }`}
          >
            <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
            {modoConectar
              ? origemConexaoId
                ? 'Clique no destino'
                : 'Clique na origem'
              : 'Conectar'}
          </button>

          {codigos.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setModalArtigoAberto('inserir_no');
                setBuscaArtigoModal('');
              }}
              title="Inserir um artigo da biblioteca como bloco no mapa"
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Inserir artigo</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              aplicarMudancaMapa((m) => ({
                ...m,
                nos: organizarLayoutMapaMental(m.nos, m.conexoes),
              }));
              setTimeout(centralizarMapa, 40);
            }}
            title="Organizar nós automaticamente"
            className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden md:inline">Organizar</span>
          </button>

          <button
            type="button"
            disabled={historicoUndo.length === 0}
            onClick={desfazer}
            title="Desfazer (Ctrl+Z)"
            aria-label="Desfazer"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
          >
            <Undo2 className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            disabled={historicoRedo.length === 0}
            onClick={refazer}
            title="Refazer (Ctrl+Y)"
            aria-label="Refazer"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
          >
            <Redo2 className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Zoom, Grade, Exportação e Inspetor */}
        <div className="flex items-center gap-1.5 shrink-0">
          <div className="hidden sm:flex items-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)]">
            <button
              type="button"
              onClick={() => ajustarZoom(viewport.zoom - 0.15)}
              aria-label="Diminuir zoom"
              className="inline-flex h-7 w-7 items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={centralizarMapa}
              title="Centralizar e ajustar zoom"
              className="px-2 text-xs font-mono-tabular text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              {Math.round(viewport.zoom * 100)}%
            </button>
            <button
              type="button"
              onClick={() => ajustarZoom(viewport.zoom + 0.15)}
              aria-label="Aumentar zoom"
              className="inline-flex h-7 w-7 items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={centralizarMapa}
            title="Ajustar mapa à tela"
            aria-label="Ajustar mapa à tela"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setAlinharGrade((v) => !v)}
            title={alinharGrade ? 'Alinhamento à grade ativado' : 'Alinhamento livre'}
            aria-label="Alternar alinhamento à grade"
            className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border cursor-pointer ${
              alinharGrade
                ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)]/10 text-[var(--accent-primary)]'
                : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)]'
            }`}
          >
            <Magnet className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            disabled={mapaEdicao.nos.length === 0}
            onClick={() => void exportarMapaMentalComoPng(mapaEdicao, tema)}
            title="Baixar imagem PNG do mapa mental"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden md:inline">PNG</span>
          </button>

          <button
            type="button"
            disabled={exportandoPdf || mapaEdicao.nos.length === 0}
            onClick={async () => {
              try {
                setExportandoPdf(true);
                await exportarMapaMentalComoPdf(mapaEdicao);
                mostrarToast('PDF em paisagem gerado com sucesso.', 'sucesso');
              } catch {
                mostrarToast('Não foi possível gerar o PDF do mapa mental.', 'erro');
              } finally {
                setExportandoPdf(false);
              }
            }}
            title="Exportar mapa mental em PDF (paisagem, fundo branco)"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
          >
            <FileText className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden md:inline">{exportandoPdf ? 'Gerando…' : 'PDF'}</span>
          </button>

          <button
            type="button"
            onClick={() => setInspetorAberto((v) => !v)}
            title="Alternar painel de edição"
            aria-label="Alternar painel de edição"
            className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border cursor-pointer ${
              inspetorAberto
                ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)]/10 text-[var(--accent-primary)]'
                : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)]'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Área Principal: Canvas + Inspetor */}
      <div className="relative flex flex-1 overflow-hidden">
        {/* Canvas Infinito Interativo */}
        <div
          ref={canvasRef}
          data-canvas-bg="1"
          onPointerDown={handlePointerDownCanvas}
          onPointerMove={handlePointerMoveCanvas}
          onPointerUp={handlePointerUpCanvas}
          onPointerCancel={handlePointerUpCanvas}
          onWheel={handleWheelCanvas}
          style={
            mostrarGrade
              ? {
                  backgroundImage: `radial-gradient(circle, ${
                    tema === 'escuro'
                      ? 'rgba(148, 163, 184, 0.22)'
                      : tema === 'sepia'
                      ? 'rgba(124, 107, 83, 0.22)'
                      : 'rgba(100, 116, 139, 0.22)'
                  } 1px, transparent 1px)`,
                  backgroundSize: `${24 * viewport.zoom}px ${24 * viewport.zoom}px`,
                  backgroundPosition: `${viewport.x}px ${viewport.y}px`,
                }
              : undefined
          }
          className={`relative flex-1 overflow-hidden touch-none select-none ${
            modoConectar ? 'cursor-crosshair' : 'cursor-grab active:cursor-grabbing'
          }`}
        >
          {/* Camada Transformada (Zoom + Pan) */}
          <div
            data-canvas-bg="1"
            style={{
              transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.zoom})`,
              transformOrigin: '0 0',
            }}
            className="absolute inset-0 pointer-events-none"
          >
            {/* Camada SVG das Conexões */}
            <svg className="overflow-visible absolute top-0 left-0 h-1 w-1 pointer-events-none">
              <defs>
                <marker
                  id="seta-mapa"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path
                    d="M 0 1.5 L 8.5 5 L 0 8.5 z"
                    fill={tema === 'escuro' ? '#64748b' : '#94a3b8'}
                  />
                </marker>
                <marker
                  id="seta-mapa-ativa"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="var(--accent-primary)" />
                </marker>
              </defs>

              {mapaEdicao.conexoes.map((con) => {
                const o = mapaNosLookup.get(con.origemId);
                const d = mapaNosLookup.get(con.destinoId);
                if (!o || !d) return null;
                const geom = calcularGeometriaConexao(o, d);
                const selecionada = conexaoSelecionadaId === con.id;

                return (
                  <g key={con.id} className="pointer-events-auto">
                    {/* Área clicável invisível mais larga */}
                    <path
                      d={geom.path}
                      fill="none"
                      stroke="transparent"
                      strokeWidth={16}
                      className="cursor-pointer"
                      onClick={(ev) => {
                        ev.stopPropagation();
                        setConexaoSelecionadaId(con.id);
                        setNoSelecionadoId(null);
                        setInspetorAberto(true);
                      }}
                    />
                    <path
                      d={geom.path}
                      fill="none"
                      stroke={
                        selecionada
                          ? 'var(--accent-primary)'
                          : tema === 'escuro'
                          ? '#64748b'
                          : tema === 'sepia'
                          ? '#a8967a'
                          : '#94a3b8'
                      }
                      strokeWidth={selecionada ? 3 : 2}
                      strokeDasharray={con.estilo === 'tracejada' ? '6 5' : undefined}
                      markerEnd={selecionada ? 'url(#seta-mapa-ativa)' : 'url(#seta-mapa)'}
                      className="pointer-events-none"
                    />
                  </g>
                );
              })}

              {/* Linha guia em modo Conectar */}
              {modoConectar && origemMouse && pontoMouseMundo && (
                <line
                  x1={origemMouse.x + estimarDimensoesNo(origemMouse).largura / 2}
                  y1={origemMouse.y + estimarDimensoesNo(origemMouse).altura / 2}
                  x2={pontoMouseMundo.x}
                  y2={pontoMouseMundo.y}
                  stroke="var(--accent-primary)"
                  strokeWidth={2}
                  strokeDasharray="5 4"
                />
              )}
            </svg>

            {/* Rótulos clicáveis das conexões */}
            {mapaEdicao.conexoes.map((con) => {
              if (!con.rotulo?.trim()) return null;
              const o = mapaNosLookup.get(con.origemId);
              const d = mapaNosLookup.get(con.destinoId);
              if (!o || !d) return null;
              const geom = calcularGeometriaConexao(o, d);
              const selecionada = conexaoSelecionadaId === con.id;
              return (
                <button
                  key={`lbl_${con.id}`}
                  type="button"
                  onClick={(ev) => {
                    ev.stopPropagation();
                    setConexaoSelecionadaId(con.id);
                    setNoSelecionadoId(null);
                    setInspetorAberto(true);
                  }}
                  style={{
                    left: `${geom.meioX}px`,
                    top: `${geom.meioY}px`,
                    transform: 'translate(-50%, -50%)',
                  }}
                  className={`pointer-events-auto absolute rounded-md border px-2 py-0.5 text-[11px] font-medium shadow-xs cursor-pointer ${
                    selecionada
                      ? 'border-[var(--accent-primary)] bg-[var(--bg-surface)] text-[var(--accent-primary)]'
                      : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                  }`}
                >
                  {con.rotulo}
                </button>
              );
            })}

            {/* Nós do Mapa Mental */}
            {mapaEdicao.nos.map((no) => {
              const est = obterEstiloCorNo(no.cor, tema);
              const selecionado = noSelecionadoId === no.id;
              const ehOrigem = origemConexaoId === no.id;
              const editandoInline = noEditandoInlineId === no.id;
              const largura = no.largura || (no.forma === 'destaque' ? 230 : 210);

              const classeForma =
                no.forma === 'arredondado'
                  ? 'rounded-full px-5 py-3'
                  : no.forma === 'destaque'
                  ? 'rounded-2xl px-4 py-3 border-2'
                  : no.forma === 'retangulo'
                  ? 'rounded-md px-3.5 py-2.5'
                  : 'rounded-xl px-3.5 py-3';

              const classeTitulo =
                no.tamanhoTexto === 'g'
                  ? 'text-base font-bold leading-snug'
                  : no.tamanhoTexto === 'p'
                  ? 'text-xs font-semibold leading-snug'
                  : 'text-sm font-semibold leading-snug';

              return (
                <div
                  key={no.id}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    if (editandoInline) return;

                    if (modoConectar) {
                      if (!origemConexaoId) {
                        setOrigemConexaoId(no.id);
                        setNoSelecionadoId(no.id);
                      } else if (origemConexaoId === no.id) {
                        setOrigemConexaoId(null);
                      } else {
                        conectarNos(origemConexaoId, no.id);
                        setOrigemConexaoId(null);
                        setModoConectar(false);
                        setPontoMouseMundo(null);
                      }
                      return;
                    }

                    setNoSelecionadoId(no.id);
                    setConexaoSelecionadaId(null);

                    dragEstadoRef.current = {
                      tipo: 'no',
                      noId: no.id,
                      startX: e.clientX,
                      startY: e.clientY,
                      origX: no.x,
                      origY: no.y,
                      moveu: false,
                      snapshotAntes: {
                        nos: mapaEdicao.nos,
                        conexoes: mapaEdicao.conexoes,
                      },
                    };
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    setNoSelecionadoId(no.id);
                    setNoEditandoInlineId(no.id);
                    setTextoInlineTemp(no.titulo);
                  }}
                  style={{
                    left: `${no.x}px`,
                    top: `${no.y}px`,
                    width: `${largura}px`,
                    backgroundColor: est.bg,
                    borderColor: selecionado || ehOrigem ? 'var(--accent-primary)' : est.border,
                    color: est.text,
                    boxShadow:
                      selecionado || ehOrigem
                        ? '0 0 0 3px color-mix(in srgb, var(--accent-primary) 22%, transparent)'
                        : '0 2px 8px rgba(15, 23, 42, 0.06)',
                  }}
                  className={`pointer-events-auto group absolute border transition-shadow ${classeForma} ${
                    modoConectar ? 'cursor-crosshair' : 'cursor-move'
                  }`}
                >
                  {editandoInline ? (
                    <input
                      type="text"
                      autoFocus
                      value={textoInlineTemp}
                      onChange={(e) => setTextoInlineTemp(e.target.value)}
                      onBlur={confirmarEdicaoInline}
                      onKeyDown={(e) => {
                        e.stopPropagation();
                        if (e.key === 'Enter') confirmarEdicaoInline();
                        if (e.key === 'Escape') setNoEditandoInlineId(null);
                      }}
                      onPointerDown={(e) => e.stopPropagation()}
                      className="w-full rounded border border-[var(--accent-primary)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-sm font-semibold text-[var(--text-primary)] focus:outline-none"
                    />
                  ) : (
                    <p className={`${classeTitulo} break-words`}>{no.titulo}</p>
                  )}

                  {no.notas?.trim() && (
                    <p
                      className={`mt-1.5 whitespace-pre-line text-xs leading-relaxed opacity-85 line-clamp-4 ${
                        no.forma === 'arredondado' ? 'text-center' : ''
                      }`}
                    >
                      {no.notas}
                    </p>
                  )}

                  {no.artigoRotulo && (
                    <div className="mt-2 flex items-center justify-between gap-2 border-t border-black/10 dark:border-white/10 pt-1.5">
                      <button
                        type="button"
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (no.codigoId && no.artigoId) {
                            void abrirArtigoNoLeitor(no.codigoId, no.artigoId);
                          }
                        }}
                        className="inline-flex items-center gap-1 text-[11px] font-mono-tabular font-semibold underline-offset-2 hover:underline cursor-pointer"
                      >
                        <BookOpen className="h-3 w-3 shrink-0" aria-hidden="true" />
                        <span className="truncate">{no.artigoRotulo}</span>
                      </button>
                    </div>
                  )}

                  {/* Atalho rápido "+ Ramo" no nó selecionado */}
                  {selecionado && !editandoInline && (
                    <button
                      type="button"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        adicionarRamoFilho(no.id);
                      }}
                      title="Adicionar ramo filho (Tab)"
                      aria-label="Adicionar ramo filho"
                      className="absolute -right-3 top-1/2 -translate-y-1/2 flex h-6 w-6 items-center justify-center rounded-full border border-[var(--accent-primary)] bg-[var(--bg-surface)] text-[var(--accent-primary)] shadow-sm hover:bg-[var(--accent-primary)] hover:text-white cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {/* Barra flutuante discreta de status/ajuda no canto inferior esquerdo */}
          <div className="pointer-events-none absolute bottom-3 left-3 hidden sm:flex items-center gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)]/95 px-3 py-1.5 text-[11px] text-[var(--text-muted)] shadow-sm">
            <span className="tabular-nums">
              {mapaEdicao.nos.length} nós · {mapaEdicao.conexoes.length} ligações
            </span>
            <span aria-hidden="true">·</span>
            <span>Duplo clique edita · Tab cria ramo · Arraste o fundo para mover</span>
          </div>
        </div>

        {/* Painel Inspetor Direito (Contextual para Nó, Conexão ou Mapa) */}
        {inspetorAberto && (
          <aside className="absolute inset-y-0 right-0 z-20 flex w-80 max-w-[90vw] flex-col border-l border-[var(--border-hairline)] bg-[var(--bg-surface)] shadow-xl lg:static lg:shadow-none">
            <div className="flex items-center justify-between border-b border-[var(--border-hairline)] px-4 py-3">
              <span className="text-xs font-semibold text-[var(--text-primary)]">
                {noSelecionado
                  ? 'Editar nó'
                  : conexaoSelecionada
                  ? 'Editar ligação'
                  : 'Propriedades do mapa'}
              </span>
              <button
                type="button"
                onClick={() => setInspetorAberto(false)}
                aria-label="Fechar painel"
                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] lg:hidden cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="touch-scroll flex-1 overflow-y-auto p-4 space-y-5">
              {noSelecionado ? (
                <>
                  <div>
                    <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                      Título do bloco
                    </label>
                    <input
                      type="text"
                      value={noSelecionado.titulo}
                      onChange={(e) =>
                        atualizarNoSelecionado({ titulo: e.target.value })
                      }
                      className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                      Anotações / Resumo
                    </label>
                    <textarea
                      rows={4}
                      value={noSelecionado.notas || ''}
                      onChange={(e) =>
                        atualizarNoSelecionado({ notas: e.target.value })
                      }
                      placeholder="Escreva detalhes, mnemônicos, prazos ou observações..."
                      className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-xs leading-relaxed text-[var(--text-primary)]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                      Cor do bloco
                    </label>
                    <div className="flex flex-wrap gap-2">
                      {CORES_NO_MAPA.map((cor) => {
                        const ativa = noSelecionado.cor === cor.id;
                        return (
                          <button
                            key={cor.id}
                            type="button"
                            onClick={() => atualizarNoSelecionado({ cor: cor.id })}
                            title={cor.nome}
                            aria-label={cor.nome}
                            style={{ backgroundColor: cor.swatchHex }}
                            className={`flex h-7 w-7 items-center justify-center rounded-full text-white transition-transform cursor-pointer ${
                              ativa ? 'ring-2 ring-offset-2 ring-[var(--accent-primary)] scale-105' : 'opacity-85 hover:opacity-100'
                            }`}
                          >
                            {ativa && <Check className="h-3.5 w-3.5" />}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                      Formato
                    </label>
                    <div className="grid grid-cols-2 gap-1.5">
                      {FORMAS_NO_MAPA.map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => atualizarNoSelecionado({ forma: f.id })}
                          className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium cursor-pointer ${
                            noSelecionado.forma === f.id
                              ? 'border-[var(--accent-primary)] bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                              : 'border-[var(--border-hairline)] text-[var(--text-secondary)] hover:bg-[var(--bg-canvas)]'
                          }`}
                        >
                          {f.nome}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                        Texto
                      </label>
                      <div className="grid grid-cols-3 gap-1">
                        {(['p', 'm', 'g'] as const).map((tam) => (
                          <button
                            key={tam}
                            type="button"
                            onClick={() => atualizarNoSelecionado({ tamanhoTexto: tam })}
                            className={`rounded-md border py-1 text-xs font-semibold uppercase cursor-pointer ${
                              (noSelecionado.tamanhoTexto || 'm') === tam
                                ? 'border-[var(--accent-primary)] bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                                : 'border-[var(--border-hairline)] text-[var(--text-secondary)]'
                            }`}
                          >
                            {tam}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1 tabular-nums">
                        Largura ({noSelecionado.largura || 210}px)
                      </label>
                      <input
                        type="range"
                        min={160}
                        max={340}
                        step={10}
                        value={noSelecionado.largura || 210}
                        onChange={(e) =>
                          atualizarNoSelecionado({ largura: Number(e.target.value) })
                        }
                        className="w-full accent-[var(--accent-primary)]"
                      />
                    </div>
                  </div>

                  {/* Artigo vinculado */}
                  <div className="border-t border-[var(--border-hairline)] pt-4 space-y-2">
                    <span className="block text-xs font-medium text-[var(--text-secondary)]">
                      Artigo da biblioteca vinculado
                    </span>
                    {noSelecionado.artigoRotulo ? (
                      <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-2.5 space-y-2">
                        <p className="text-xs font-mono-tabular font-semibold text-[var(--text-primary)]">
                          {noSelecionado.artigoRotulo}
                        </p>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              if (noSelecionado.codigoId && noSelecionado.artigoId) {
                                void abrirArtigoNoLeitor(
                                  noSelecionado.codigoId,
                                  noSelecionado.artigoId
                                );
                              }
                            }}
                            className="flex-1 rounded-md bg-[var(--accent-primary)] py-1.5 text-xs font-medium text-white cursor-pointer"
                          >
                            Abrir no leitor
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              atualizarNoSelecionado({
                                artigoId: undefined,
                                codigoId: undefined,
                                artigoRotulo: undefined,
                              })
                            }
                            aria-label="Desvincular artigo"
                            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[var(--border-hairline)] text-[var(--text-muted)] hover:text-red-600 cursor-pointer"
                          >
                            <Unlink className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={codigos.length === 0}
                        onClick={() => {
                          setModalArtigoAberto('vincular');
                          setBuscaArtigoModal('');
                        }}
                        className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                      >
                        <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                        {codigos.length > 0 ? 'Vincular artigo' : 'Importe um código antes'}
                      </button>
                    )}
                  </div>

                  {/* Ações do nó */}
                  <div className="border-t border-[var(--border-hairline)] pt-4 space-y-2">
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => adicionarRamoFilho(noSelecionado.id)}
                        className="inline-flex items-center justify-center gap-1 rounded-lg border border-[var(--border-hairline)] py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
                      >
                        <GitBranch className="h-3.5 w-3.5" aria-hidden="true" />
                        Novo ramo
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const copia: NoMapaMental = {
                            ...noSelecionado,
                            id: gerarIdCurto('no'),
                            titulo: `${noSelecionado.titulo} (cópia)`,
                            x: noSelecionado.x + 36,
                            y: noSelecionado.y + 36,
                          };
                          aplicarMudancaMapa((m) => ({
                            ...m,
                            nos: [...m.nos, copia],
                          }));
                          setNoSelecionadoId(copia.id);
                        }}
                        className="inline-flex items-center justify-center gap-1 rounded-lg border border-[var(--border-hairline)] py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
                      >
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        Duplicar
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={removerSelecionado}
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-red-500/30 py-2 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-500/10 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Remover nó
                    </button>
                  </div>
                </>
              ) : conexaoSelecionada ? (
                <>
                  <div>
                    <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                      Rótulo da ligação (opcional)
                    </label>
                    <input
                      type="text"
                      value={conexaoSelecionada.rotulo || ''}
                      onChange={(e) =>
                        atualizarConexaoSelecionada({ rotulo: e.target.value })
                      }
                      placeholder="Ex.: exceção, requisito, prazo..."
                      className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                      Estilo da linha
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      {(
                        [
                          { id: 'solida', nome: 'Sólida' },
                          { id: 'tracejada', nome: 'Tracejada' },
                        ] as Array<{ id: EstiloConexaoMapaMental; nome: string }>
                      ).map((st) => (
                        <button
                          key={st.id}
                          type="button"
                          onClick={() =>
                            atualizarConexaoSelecionada({ estilo: st.id })
                          }
                          className={`rounded-lg border py-1.5 text-xs font-medium cursor-pointer ${
                            conexaoSelecionada.estilo === st.id
                              ? 'border-[var(--accent-primary)] bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                              : 'border-[var(--border-hairline)] text-[var(--text-secondary)]'
                          }`}
                        >
                          {st.nome}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-2 border-t border-[var(--border-hairline)] pt-4">
                    <button
                      type="button"
                      onClick={() =>
                        atualizarConexaoSelecionada({
                          origemId: conexaoSelecionada.destinoId,
                          destinoId: conexaoSelecionada.origemId,
                        })
                      }
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--border-hairline)] py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
                    >
                      <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
                      Inverter direção da seta
                    </button>
                    <button
                      type="button"
                      onClick={removerSelecionado}
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-red-500/30 py-2 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-500/10 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Remover ligação
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                      Descrição do mapa
                    </label>
                    <textarea
                      rows={3}
                      value={mapaEdicao.descricao || ''}
                      onChange={(e) =>
                        aplicarMudancaMapa(
                          (m) => ({ ...m, descricao: e.target.value }),
                          false
                        )
                      }
                      placeholder="Resumo ou objetivo deste mapa mental..."
                      className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--text-primary)]"
                    />
                  </div>

                  {codigos.length > 0 && (
                    <div>
                      <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                        Código associado
                      </label>
                      <select
                        value={mapaEdicao.codigoId || ''}
                        onChange={(e) =>
                          aplicarMudancaMapa(
                            (m) => ({
                              ...m,
                              codigoId: e.target.value || undefined,
                            }),
                            false
                          )
                        }
                        className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--text-primary)]"
                      >
                        <option value="">Nenhum</option>
                        {codigos.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.sigla} — {c.nome}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div className="flex items-center justify-between border-t border-[var(--border-hairline)] pt-4">
                    <span className="text-xs text-[var(--text-secondary)]">
                      Mostrar grade de pontos
                    </span>
                    <button
                      type="button"
                      onClick={() => setMostrarGrade((v) => !v)}
                      className={`rounded-lg border px-2.5 py-1 text-xs font-medium cursor-pointer ${
                        mostrarGrade
                          ? 'border-[var(--accent-primary)] bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                          : 'border-[var(--border-hairline)] text-[var(--text-muted)]'
                      }`}
                    >
                      {mostrarGrade ? 'Visível' : 'Oculta'}
                    </button>
                  </div>

                  <div className="border-t border-[var(--border-hairline)] pt-4 space-y-2 text-xs text-[var(--text-muted)]">
                    <p className="font-semibold text-[var(--text-secondary)]">
                      Como montar seu mapa
                    </p>
                    <ul className="space-y-1.5 leading-relaxed">
                      <li>• Arraste qualquer bloco livremente pela tela.</li>
                      <li>• Dê duplo clique em um bloco para editar o texto rápido.</li>
                      <li>• Pressione Tab para criar um subtópico conectado.</li>
                      <li>• Use &ldquo;Conectar&rdquo; para ligar quaisquer dois blocos.</li>
                      <li>• Clique e arraste o fundo para mover a área de trabalho.</li>
                    </ul>
                  </div>
                </>
              )}
            </div>
          </aside>
        )}
      </div>

      {/* Modal para vincular ou inserir artigo da biblioteca */}
      {modalArtigoAberto && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Selecionar artigo da biblioteca"
        >
          <div className="flex max-h-[82dvh] w-full max-w-xl flex-col rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] shadow-2xl">
            <div className="flex items-center justify-between border-b border-[var(--border-hairline)] px-5 py-3.5">
              <div className="flex items-center gap-2">
                <Pencil className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  {modalArtigoAberto === 'vincular'
                    ? 'Vincular artigo ao nó selecionado'
                    : 'Inserir artigo como novo nó'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setModalArtigoAberto(null)}
                aria-label="Fechar"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="border-b border-[var(--border-hairline)] p-4 space-y-3">
              <select
                value={codigoModalId}
                onChange={(e) => setCodigoModalId(e.target.value)}
                aria-label="Selecionar código"
                className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--text-primary)]"
              >
                {codigos.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.sigla} — {c.nome}
                  </option>
                ))}
              </select>

              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={buscaArtigoModal}
                  onChange={(e) => setBuscaArtigoModal(e.target.value)}
                  placeholder="Filtrar por número do artigo ou palavra-chave..."
                  className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] py-2 pl-8 pr-3 text-xs text-[var(--text-primary)]"
                />
              </div>
            </div>

            <div className="touch-scroll flex-1 overflow-y-auto divide-y divide-[var(--border-hairline)]">
              {artigosFiltradosModal.length === 0 ? (
                <p className="p-8 text-center text-xs text-[var(--text-muted)]">
                  Nenhum artigo encontrado neste código.
                </p>
              ) : (
                artigosFiltradosModal.map((art) => (
                  <button
                    key={art.id}
                    type="button"
                    onClick={() => handleSelecionarArtigoModal(art)}
                    className="block w-full px-5 py-3 text-left hover:bg-[var(--bg-subtle)]/70 transition-colors cursor-pointer"
                  >
                    <p className="text-xs font-semibold text-[var(--text-primary)]">
                      {formatarRotuloUnidade(art)}
                      {art.epigrafe && art.tipoUnidade !== 'secao'
                        ? ` — ${art.epigrafe}`
                        : ''}
                    </p>
                    <p className="mt-1 text-xs text-[var(--text-muted)] line-clamp-2">
                      {art.blocos[0]?.texto || art.textoIntegral}
                    </p>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
