import {
  Document,
  ExternalHyperlink,
  Footer,
  Header,
  HeadingLevel,
  ImageRun,
  Packer,
  PageNumber,
  Paragraph,
  Tab,
  TabStopPosition,
  TabStopType,
  TextRun,
} from 'docx';
import { GState, jsPDF } from 'jspdf';
import {
  INSTAGRAM_HANDLE,
  INSTAGRAM_URL,
  SITE_LABEL,
  SITE_URL,
} from '@/src/config/siteBrand';
import { segmentarTextoComGrifos } from '@/src/parser/anchor';
import { formatarHierarquiaResumo } from '@/src/parser/legalParser';
import type {
  Anotacao,
  Artigo,
  Codigo,
  CorConfig,
  Grifo,
  NotaCaderno,
} from '@/src/types/domain';
import {
  extrairTextoDeHtmlSeguro,
  formatarNomeArquivoLeiSeca,
  parsearHtmlSeguroParaNos,
  type SafeHtmlNode,
  sanitizarNomeArquivo,
} from '@/src/utils/security';
import { formatarDataBR, formatarRotuloUnidade } from '@/src/utils/studyHelpers';

export type EscopoExportacao = 'codigo_inteiro' | 'intervalo' | 'somente_marcados';
export type AgrupamentoExportacao = 'ordem_codigo' | 'por_cor';
export type FormatoExportacao = 'pdf' | 'docx' | 'markdown';

export interface OpcoesExportacao {
  codigoId: string;
  escopo: EscopoExportacao;
  artigoInicio?: number;
  artigoFim?: number;
  somenteTrechosGrifados: boolean;
  incluirTextoIntegral: boolean;
  incluirArtigosSemMarcacoes: boolean;
  agrupamento: AgrupamentoExportacao;
  formato: FormatoExportacao;
}

export interface CadernoExportMeta {
  id: string;
  nome: string;
  descricao?: string;
  cor?: string;
  incluirTodasMarcacoesDosArtigos?: boolean;
  notasLivres: NotaCaderno[];
  siglasPorCodigoId: Record<string, string>;
  nomesPorCodigoId?: Record<string, string>;
}

export interface DadosExportacaoPreparados {
  codigo: Codigo;
  cores: CorConfig[];
  artigosFiltrados: Artigo[];
  grifosPorArtigo: Map<string, Grifo[]>;
  anotacoesPorArtigo: Map<string, Anotacao[]>;
  opcoes: OpcoesExportacao;
  cadernoMeta?: CadernoExportMeta;
}

export function prepararDadosExportacao(
  codigo: Codigo,
  todosArtigos: Artigo[],
  todosGrifos: Grifo[],
  todasAnotacoes: Anotacao[],
  cores: CorConfig[],
  opcoes: OpcoesExportacao
): DadosExportacaoPreparados {
  const grifosPorArtigo = new Map<string, Grifo[]>();
  for (const g of todosGrifos) {
    const arr = grifosPorArtigo.get(g.artigoId) || [];
    arr.push(g);
    grifosPorArtigo.set(g.artigoId, arr);
  }

  const anotacoesPorArtigo = new Map<string, Anotacao[]>();
  for (const n of todasAnotacoes) {
    const arr = anotacoesPorArtigo.get(n.artigoId) || [];
    arr.push(n);
    anotacoesPorArtigo.set(n.artigoId, arr);
  }

  let filtrados = [...todosArtigos].sort((a, b) => a.ordem - b.ordem);

  if (opcoes.escopo === 'intervalo') {
    const ini = opcoes.artigoInicio ?? 0;
    const fim = opcoes.artigoFim ?? 999999;
    filtrados = filtrados.filter((a) => a.numeroSort >= ini && a.numeroSort <= fim);
  }

  if (opcoes.escopo === 'somente_marcados' || !opcoes.incluirArtigosSemMarcacoes) {
    filtrados = filtrados.filter(
      (a) =>
        (grifosPorArtigo.get(a.id)?.length || 0) > 0 ||
        (anotacoesPorArtigo.get(a.id)?.length || 0) > 0
    );
  }

  return {
    codigo,
    cores,
    artigosFiltrados: filtrados,
    grifosPorArtigo,
    anotacoesPorArtigo,
    opcoes,
  };
}

function baixarBlob(blob: Blob, nomeArquivo: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = sanitizarNomeArquivo(nomeArquivo);
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function hexParaRgb(hex: string): [number, number, number] {
  const limpo = hex.replace('#', '');
  if (limpo.length !== 6) return [254, 240, 138];
  const r = parseInt(limpo.slice(0, 2), 16);
  const g = parseInt(limpo.slice(2, 4), 16);
  const b = parseInt(limpo.slice(4, 6), 16);
  return [r, g, b];
}

function corParaDocxHighlight(
  corId: string
): 'yellow' | 'green' | 'cyan' | 'magenta' | 'darkYellow' | 'lightGray' {
  switch (corId) {
    case 'amarelo':
      return 'yellow';
    case 'verde':
      return 'green';
    case 'azul':
      return 'cyan';
    case 'rosa':
      return 'magenta';
    case 'laranja':
      return 'darkYellow';
    default:
      return 'yellow';
  }
}

export function gerarNomeArquivoExportacao(
  codigo: Pick<Codigo, 'nome' | 'sigla'>,
  formato: FormatoExportacao
): string {
  const nomeBase = (codigo.nome || '').trim() || (codigo.sigla || '').trim() || 'Documento';
  const ext = formato === 'markdown' ? 'md' : formato;
  return formatarNomeArquivoLeiSeca(nomeBase, ext, 'Documento');
}

export async function executarExportacao(dados: DadosExportacaoPreparados): Promise<void> {
  const { codigo, opcoes } = dados;

  if (opcoes.formato === 'markdown') {
    const md = gerarMarkdownEsquematizado(dados);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    baixarBlob(blob, gerarNomeArquivoExportacao(codigo, 'markdown'));
    return;
  }

  if (opcoes.formato === 'docx') {
    const blob = await gerarDocxEsquematizado(dados);
    baixarBlob(blob, gerarNomeArquivoExportacao(codigo, 'docx'));
    return;
  }

  if (opcoes.formato === 'pdf') {
    const imagemCabecalho = await carregarImagemCabecalhoPdf();
    const blob = gerarPdfEsquematizado(dados, imagemCabecalho);
    baixarBlob(blob, gerarNomeArquivoExportacao(codigo, 'pdf'));
  }
}

export function gerarMarkdownEsquematizado(dados: DadosExportacaoPreparados): string {
  const {
    codigo,
    cores,
    artigosFiltrados,
    grifosPorArtigo,
    anotacoesPorArtigo,
    opcoes,
    cadernoMeta,
  } = dados;
  const mapaCores = new Map(cores.map((c) => [c.id, c]));
  const linhas: string[] = [];

  const rotuloArtigo = (art: Artigo): string => {
    const base = formatarRotuloUnidade(art);
    const sigla = cadernoMeta?.siglasPorCodigoId?.[art.codigoId];
    return sigla ? `${sigla} · ${base}` : base;
  };

  linhas.push(
    `*Estudo de Lei Seca · [${SITE_LABEL}](${SITE_URL}) · [${INSTAGRAM_HANDLE}](${INSTAGRAM_URL})*`
  );
  linhas.push('');
  if (cadernoMeta) {
    linhas.push(`# ${cadernoMeta.nome}`);
    if (cadernoMeta.descricao) {
      linhas.push(`> ${cadernoMeta.descricao}`);
    }
    const partesMeta = [
      `Caderno específico exportado via Estudo de Lei Seca em ${formatarDataBR(Date.now())}`,
      `${artigosFiltrados.length} artigo(s)`,
    ];
    if (cadernoMeta.notasLivres.length > 0) {
      partesMeta.push(`${cadernoMeta.notasLivres.length} anotação(ões) do caderno`);
    }
    linhas.push(`*${partesMeta.join(' · ')}*`);
  } else {
    linhas.push(`# ${codigo.nome} (${codigo.sigla})`);
    linhas.push(
      `*Exportado via Estudo de Lei Seca em ${formatarDataBR(Date.now())} · ${artigosFiltrados.length} artigo(s)*`
    );
  }
  linhas.push('');
  linhas.push('---');
  linhas.push('');

  if (cadernoMeta && cadernoMeta.notasLivres.length > 0) {
    linhas.push('## Anotações e Resumos do Caderno');
    linhas.push('');
    for (const nota of cadernoMeta.notasLivres) {
      linhas.push(`### ${nota.titulo}`);
      const corpo = formatarNotaParaMarkdown(nota);
      if (corpo) {
        linhas.push(corpo);
      }
      if (nota.jurisprudencia) {
        linhas.push(`- *Jurisprudência/Súmula:* ${nota.jurisprudencia}`);
      }
      linhas.push('');
    }
    linhas.push('---');
    linhas.push('');
  }

  if (opcoes.agrupamento === 'por_cor') {
    const notasIncluidas = new Set<string>();
    for (const cor of cores) {
      const itensCor: Array<{ art: Artigo; grifo: Grifo; notas: Anotacao[] }> = [];
      const notasAvulsasCor: Array<{ art: Artigo; nota: Anotacao }> = [];
      for (const art of artigosFiltrados) {
        const gs = (grifosPorArtigo.get(art.id) || []).filter((g) => g.corId === cor.id);
        const ns = anotacoesPorArtigo.get(art.id) || [];
        for (const g of gs) {
          const vinculadas = ns.filter((n) => n.grifoId === g.id);
          vinculadas.forEach((n) => notasIncluidas.add(n.id));
          itensCor.push({
            art,
            grifo: g,
            notas: vinculadas,
          });
        }
        for (const n of ns) {
          if (!n.grifoId && n.corId === cor.id) {
            notasIncluidas.add(n.id);
            notasAvulsasCor.push({ art, nota: n });
          }
        }
      }
      if (itensCor.length === 0 && notasAvulsasCor.length === 0) continue;
      linhas.push(`## ${cor.nome}${cor.significado ? ` — ${cor.significado}` : ''}`);
      linhas.push('');
      for (const item of itensCor) {
        const hier = formatarHierarquiaResumo(item.art.hierarquia);
        if (hier) linhas.push(`*${hier}*`);
        linhas.push(`### ${rotuloArtigo(item.art)}`);
        linhas.push(`> ==${item.grifo.trecho}==`);
        for (const n of item.notas) {
          const corpoMd = formatarNotaParaMarkdown(n).replace(/\n/g, '\n  ');
          linhas.push(`- **Nota:** ${corpoMd}`);
          if (n.jurisprudencia) linhas.push(`  - *Jurisprudência:* ${n.jurisprudencia}`);
        }
        linhas.push('');
      }
      for (const av of notasAvulsasCor) {
        const hier = formatarHierarquiaResumo(av.art.hierarquia);
        if (hier) linhas.push(`*${hier}*`);
        linhas.push(`### ${rotuloArtigo(av.art)}`);
        if (av.nota.trechoSelecionado) {
          linhas.push(`> "${av.nota.trechoSelecionado}"`);
        }
        const corpoMd = formatarNotaParaMarkdown(av.nota).replace(/\n/g, '\n  ');
        linhas.push(`- **Nota:** ${corpoMd}`);
        if (av.nota.jurisprudencia) {
          linhas.push(`  - *Jurisprudência:* ${av.nota.jurisprudencia}`);
        }
        linhas.push('');
      }
    }

    const notasSemCor: Array<{ art: Artigo; nota: Anotacao }> = [];
    for (const art of artigosFiltrados) {
      const ns = anotacoesPorArtigo.get(art.id) || [];
      for (const n of ns) {
        if (!notasIncluidas.has(n.id)) {
          notasSemCor.push({ art, nota: n });
        }
      }
    }
    if (notasSemCor.length > 0) {
      linhas.push('## Anotações gerais');
      linhas.push('');
      for (const item of notasSemCor) {
        const hier = formatarHierarquiaResumo(item.art.hierarquia);
        if (hier) linhas.push(`*${hier}*`);
        linhas.push(`### ${rotuloArtigo(item.art)}`);
        if (item.nota.trechoSelecionado) {
          linhas.push(`> "${item.nota.trechoSelecionado}"`);
        }
        const corpoMd = formatarNotaParaMarkdown(item.nota).replace(/\n/g, '\n  ');
        linhas.push(`- **Nota:** ${corpoMd}`);
        if (item.nota.jurisprudencia) {
          linhas.push(`  - *Jurisprudência:* ${item.nota.jurisprudencia}`);
        }
        linhas.push('');
      }
    }
    linhas.push('---');
    linhas.push(
      `*Gerado por Lei Seca · [${SITE_LABEL}](${SITE_URL}) · [${INSTAGRAM_HANDLE}](${INSTAGRAM_URL})*`
    );
    return linhas.join('\n');
  }

  for (const art of artigosFiltrados) {
    const hier = formatarHierarquiaResumo(art.hierarquia);
    if (hier) linhas.push(`*${hier}*`);
    linhas.push(
      `## ${rotuloArtigo(art)}${
        art.epigrafe && art.tipoUnidade !== 'secao' ? ` — ${art.epigrafe}` : ''
      }`
    );
    linhas.push('');

    const gs = grifosPorArtigo.get(art.id) || [];
    const ns = anotacoesPorArtigo.get(art.id) || [];
    const mapaBlocos = new Map(art.blocos.map((b) => [b.id, b]));

    if (opcoes.somenteTrechosGrifados || !opcoes.incluirTextoIntegral) {
      for (const g of gs) {
        const c = mapaCores.get(g.corId);
        const bloco = mapaBlocos.get(g.blocoId);
        const rotuloBloco =
          bloco && bloco.tipo !== 'caput' && art.tipoUnidade !== 'secao'
            ? `${bloco.rotulo} · `
            : '';
        linhas.push(`- **[${c?.nome || g.corId}]** ${rotuloBloco}==${g.trecho}==`);
      }
    } else {
      for (const bloco of art.blocos) {
        const gsBloco = gs.filter((g) => g.blocoId === bloco.id);
        const segs = segmentarTextoComGrifos(bloco.texto, gsBloco);
        const textoComMarcacao = segs
          .map((s) => {
            if (s.grifos.length === 0) return s.texto;
            const c = mapaCores.get(s.grifos[0].corId);
            return `==${s.texto}== [${c?.nome || s.grifos[0].corId}]`;
          })
          .join('');
        const prefixo =
          bloco.tipo === 'caput'
            ? !art.tipoUnidade || art.tipoUnidade === 'artigo'
              ? `**Art. ${art.numero}.** `
              : art.tipoUnidade === 'secao'
              ? ''
              : `**${bloco.rotulo}:** `
            : art.tipoUnidade === 'secao'
            ? ''
            : `**${bloco.rotulo}** `;
        const indent = bloco.nivel > 0 ? '  '.repeat(bloco.nivel) : '';
        linhas.push(`${indent}${prefixo}${textoComMarcacao}`);
      }
    }

    if (ns.length > 0) {
      linhas.push('');
      linhas.push('**Anotações:**');
      for (const n of ns) {
        const trechoInfo = n.trechoSelecionado ? `*(Sobre "${n.trechoSelecionado}")* ` : '';
        const tagsInfo = n.tags.length > 0 ? ` \`[${n.tags.join(', ')}]\`` : '';
        const corpoMd = formatarNotaParaMarkdown(n).replace(/\n/g, '\n  ');
        linhas.push(`- ${trechoInfo}${corpoMd}${tagsInfo}`);
        if (n.jurisprudencia) {
          linhas.push(`  - *Jurisprudência/Súmula:* ${n.jurisprudencia}`);
        }
      }
    }
    linhas.push('');
  }

  linhas.push('---');
  linhas.push(
    `*Gerado por Lei Seca · [${SITE_LABEL}](${SITE_URL}) · [${INSTAGRAM_HANDLE}](${INSTAGRAM_URL})*`
  );

  return linhas.join('\n');
}

export interface EstiloTextoRico {
  negrito?: boolean;
  italico?: boolean;
  sublinhado?: boolean;
  tachado?: boolean;
  codigo?: boolean;
}

export interface RunTextoRico extends EstiloTextoRico {
  texto: string;
}

export interface BlocoNotaRico {
  tipo: 'paragrafo' | 'item_lista' | 'citacao' | 'linha_vazia';
  marcador?: string;
  nivelLista?: number;
  ordenado?: boolean;
  indiceOrdenado?: number;
  runs: RunTextoRico[];
}

const TAGS_BLOCO_RICO = new Set(['p', 'div', 'blockquote', 'pre']);

function mesmoEstiloRico(a: EstiloTextoRico, b: EstiloTextoRico): boolean {
  return (
    !!a.negrito === !!b.negrito &&
    !!a.italico === !!b.italico &&
    !!a.sublinhado === !!b.sublinhado &&
    !!a.tachado === !!b.tachado &&
    !!a.codigo === !!b.codigo
  );
}

function apenasBrNosFilhos(filhos: SafeHtmlNode[] = []): boolean {
  if (filhos.length === 0) return false;
  let temBr = false;
  for (const f of filhos) {
    if (f.tipo === 'elemento' && f.tag === 'br') {
      temBr = true;
      continue;
    }
    if (f.tipo === 'texto' && !(f.texto || '').replace(/\u00a0/g, ' ').trim()) {
      continue;
    }
    return false;
  }
  return temBr;
}

function limparRunsDeBloco(runs: RunTextoRico[]): RunTextoRico[] {
  const mesclados: RunTextoRico[] = [];
  for (const r of runs) {
    if (!r.texto) continue;
    const ant = mesclados[mesclados.length - 1];
    if (ant && mesmoEstiloRico(ant, r)) {
      ant.texto += r.texto;
    } else {
      mesclados.push({ ...r });
    }
  }
  while (mesclados.length > 0) {
    const primeiro = mesclados[0];
    const semInicio = primeiro.texto.replace(/^\s+/, '');
    if (semInicio.length === 0) {
      mesclados.shift();
    } else {
      primeiro.texto = semInicio;
      break;
    }
  }
  while (mesclados.length > 0) {
    const ultimo = mesclados[mesclados.length - 1];
    const semFim = ultimo.texto.replace(/\s+$/, '');
    if (semFim.length === 0) {
      mesclados.pop();
    } else {
      ultimo.texto = semFim;
      break;
    }
  }
  return mesclados;
}

export function extrairBlocosRicosDeNota(
  n: Pick<Anotacao, 'conteudoHtml' | 'conteudoTexto'>
): BlocoNotaRico[] {
  const html = n.conteudoHtml?.trim() || '';
  if (!html) {
    const textoPlano = (n.conteudoTexto || '').replace(/\r\n?/g, '\n').trim();
    if (!textoPlano) return [];
    return textoPlano.split('\n').map((linha) => {
      if (!linha.trim()) {
        return { tipo: 'linha_vazia', runs: [] };
      }
      return { tipo: 'paragrafo', runs: [{ texto: linha }] };
    });
  }

  const nos = parsearHtmlSeguroParaNos(html);
  if (nos.length === 0) {
    const textoPlano = (n.conteudoTexto || '').replace(/\r\n?/g, '\n').trim();
    if (!textoPlano) return [];
    return textoPlano.split('\n').map((linha) =>
      linha.trim() ? { tipo: 'paragrafo', runs: [{ texto: linha }] } : { tipo: 'linha_vazia', runs: [] }
    );
  }

  const blocos: BlocoNotaRico[] = [];
  let runsAtuais: RunTextoRico[] = [];
  let contextoBlocoAtual: {
    tipo: 'paragrafo' | 'item_lista' | 'citacao';
    marcador?: string;
    nivelLista?: number;
    ordenado?: boolean;
    indiceOrdenado?: number;
  } = { tipo: 'paragrafo' };

  const descarregarBloco = (permitirVazio = false): boolean => {
    const limpos = limparRunsDeBloco(runsAtuais);
    runsAtuais = [];
    if (limpos.length === 0) {
      if (permitirVazio) {
        blocos.push({ tipo: 'linha_vazia', runs: [] });
        return true;
      }
      return false;
    }
    blocos.push({
      tipo: contextoBlocoAtual.tipo,
      marcador: contextoBlocoAtual.marcador,
      nivelLista: contextoBlocoAtual.nivelLista,
      ordenado: contextoBlocoAtual.ordenado,
      indiceOrdenado: contextoBlocoAtual.indiceOrdenado,
      runs: limpos,
    });
    return true;
  };

  const adicionarTextoComQuebras = (textoBruto: string, estilo: EstiloTextoRico) => {
    const normalizado = textoBruto.replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ');
    if (!normalizado) return;
    const partes = normalizado.split('\n');
    partes.forEach((parte, idx) => {
      if (idx > 0) {
        const haviaTexto = descarregarBloco(false);
        if (!haviaTexto && parte.length === 0) {
          blocos.push({ tipo: 'linha_vazia', runs: [] });
        }
      }
      if (parte.length > 0) {
        runsAtuais.push({ ...estilo, texto: parte });
      }
    });
  };

  const percorrer = (
    listaNos: SafeHtmlNode[],
    estilo: EstiloTextoRico,
    listaCtx?: { tipo: 'ul' | 'ol'; nivel: number; indice: number }
  ) => {
    for (const no of listaNos) {
      if (no.tipo === 'texto') {
        const raw = no.texto || '';
        // Ignora texto exclusivamente de indentação entre blocos quando não há linha aberta
        if (runsAtuais.length === 0 && /^[\n\r\t ]+$/.test(raw)) {
          continue;
        }
        adicionarTextoComQuebras(raw, estilo);
        continue;
      }

      if (no.tipo !== 'elemento' || !no.tag) continue;
      const tag = no.tag.toLowerCase();
      const filhos = no.filhos || [];

      if (tag === 'br') {
        const descarregou = descarregarBloco(false);
        if (!descarregou) {
          blocos.push({ tipo: 'linha_vazia', runs: [] });
        }
        continue;
      }

      if (tag === 'b' || tag === 'strong') {
        percorrer(filhos, { ...estilo, negrito: true }, listaCtx);
        continue;
      }
      if (tag === 'i' || tag === 'em') {
        percorrer(filhos, { ...estilo, italico: true }, listaCtx);
        continue;
      }
      if (tag === 'u') {
        percorrer(filhos, { ...estilo, sublinhado: true }, listaCtx);
        continue;
      }
      if (tag === 's' || tag === 'strike') {
        percorrer(filhos, { ...estilo, tachado: true }, listaCtx);
        continue;
      }
      if (tag === 'code') {
        percorrer(filhos, { ...estilo, codigo: true }, listaCtx);
        continue;
      }

      if (tag === 'ul' || tag === 'ol') {
        descarregarBloco(false);
        const nivel = listaCtx ? listaCtx.nivel + 1 : 0;
        const subLista = { tipo: tag as 'ul' | 'ol', nivel, indice: 1 };
        percorrer(filhos, estilo, subLista);
        descarregarBloco(false);
        continue;
      }

      if (tag === 'li') {
        descarregarBloco(false);
        const ordenado = listaCtx?.tipo === 'ol';
        const indiceAtual = listaCtx ? listaCtx.indice++ : 1;
        const nivel = listaCtx?.nivel ?? 0;
        const marcador = ordenado ? `${indiceAtual}. ` : '• ';
        const anterior = contextoBlocoAtual;
        contextoBlocoAtual = {
          tipo: 'item_lista',
          marcador,
          nivelLista: nivel,
          ordenado,
          indiceOrdenado: ordenado ? indiceAtual : undefined,
        };
        percorrer(filhos, estilo, listaCtx);
        descarregarBloco(false);
        contextoBlocoAtual = anterior;
        continue;
      }

      if (TAGS_BLOCO_RICO.has(tag)) {
        descarregarBloco(false);
        if (apenasBrNosFilhos(filhos)) {
          blocos.push({ tipo: 'linha_vazia', runs: [] });
          continue;
        }
        const anterior = contextoBlocoAtual;
        if (tag === 'blockquote') {
          contextoBlocoAtual = { tipo: 'citacao' };
        }
        const estiloBloco = tag === 'pre' ? { ...estilo, codigo: true } : estilo;
        percorrer(filhos, estiloBloco, listaCtx);
        descarregarBloco(false);
        contextoBlocoAtual = anterior;
        continue;
      }

      percorrer(filhos, estilo, listaCtx);
    }
  };

  percorrer(nos, {});
  descarregarBloco(false);

  while (blocos.length > 0 && blocos[0].tipo === 'linha_vazia') {
    blocos.shift();
  }
  while (blocos.length > 0 && blocos[blocos.length - 1].tipo === 'linha_vazia') {
    blocos.pop();
  }

  return blocos;
}

function formatarRunsMarkdown(runs: RunTextoRico[]): string {
  return runs
    .map((r) => {
      if (!r.texto) return '';
      const match = /^(\s*)([\s\S]*?)(\s*)$/.exec(r.texto);
      const lead = match?.[1] || '';
      const core = match?.[2] || '';
      const trail = match?.[3] || '';
      if (!core) return r.texto;

      let out = core;
      if (r.codigo) {
        out = `\`${out}\``;
      }
      if (r.negrito && r.italico) {
        out = `***${out}***`;
      } else if (r.negrito) {
        out = `**${out}**`;
      } else if (r.italico) {
        out = `*${out}*`;
      }
      if (r.tachado) {
        out = `~~${out}~~`;
      }
      if (r.sublinhado) {
        out = `<u>${out}</u>`;
      }
      return `${lead}${out}${trail}`;
    })
    .join('');
}

export function formatarNotaParaMarkdown(
  n: Pick<Anotacao, 'conteudoHtml' | 'conteudoTexto'>
): string {
  const blocos = extrairBlocosRicosDeNota(n);
  if (blocos.length === 0) {
    return obterTextoAnotacaoPreservandoQuebras(n);
  }
  return blocos
    .map((b) => {
      if (b.tipo === 'linha_vazia') return '';
      const conteudo = formatarRunsMarkdown(b.runs);
      if (b.tipo === 'item_lista') {
        const recuo = '  '.repeat(b.nivelLista ?? 0);
        const prefixo = b.ordenado ? `${b.indiceOrdenado ?? 1}. ` : '- ';
        return `${recuo}${prefixo}${conteudo}`;
      }
      if (b.tipo === 'citacao') {
        return `> ${conteudo}`;
      }
      return conteudo;
    })
    .join('\n');
}

export function obterTextoAnotacaoPreservandoQuebras(
  n: Pick<Anotacao, 'conteudoHtml' | 'conteudoTexto'>
): string {
  const deHtml = n.conteudoHtml ? extrairTextoDeHtmlSeguro(n.conteudoHtml) : '';
  const base = deHtml || n.conteudoTexto || '';
  return base.replace(/\r\n?/g, '\n').trim();
}

export const CAMINHO_IMAGEM_CABECALHO_PDF = '/assets/aistudio/Lei_Seca_b0ede0df.png';

export interface ImagemCabecalhoPdf {
  dataUrl: string;
  larguraPx: number;
  alturaPx: number;
}

let cacheImagemCabecalhoPdf: ImagemCabecalhoPdf | null = null;

export async function carregarImagemCabecalhoPdf(): Promise<ImagemCabecalhoPdf | null> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return null;
  }
  if (cacheImagemCabecalhoPdf) {
    return cacheImagemCabecalhoPdf;
  }

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Falha ao carregar imagem do cabeçalho do PDF.'));
      el.src = CAMINHO_IMAGEM_CABECALHO_PDF;
    });

    const larguraOrig = img.naturalWidth || img.width;
    const alturaOrig = img.naturalHeight || img.height;
    if (!larguraOrig || !alturaOrig) {
      return null;
    }

    const canvas = document.createElement('canvas');
    canvas.width = larguraOrig;
    canvas.height = alturaOrig;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      return null;
    }

    ctx.drawImage(img, 0, 0);
    const { data } = ctx.getImageData(0, 0, larguraOrig, alturaOrig);

    let minX = larguraOrig;
    let minY = alturaOrig;
    let maxX = -1;
    let maxY = -1;

    for (let py = 0; py < alturaOrig; py++) {
      for (let px = 0; px < larguraOrig; px++) {
        const idx = (py * larguraOrig + px) * 4;
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];
        const a = data[idx + 3];
        if (a > 15 && (r < 245 || g < 245 || b < 245)) {
          if (px < minX) minX = px;
          if (px > maxX) maxX = px;
          if (py < minY) minY = py;
          if (py > maxY) maxY = py;
        }
      }
    }

    if (maxX < minX || maxY < minY) {
      minX = 0;
      minY = 0;
      maxX = larguraOrig - 1;
      maxY = alturaOrig - 1;
    }

    const cropW = maxX - minX + 1;
    const cropH = maxY - minY + 1;
    const cropCanvas = document.createElement('canvas');
    cropCanvas.width = cropW;
    cropCanvas.height = cropH;
    const cropCtx = cropCanvas.getContext('2d');
    if (!cropCtx) {
      return null;
    }

    cropCtx.fillStyle = '#ffffff';
    cropCtx.fillRect(0, 0, cropW, cropH);
    cropCtx.drawImage(img, minX, minY, cropW, cropH, 0, 0, cropW, cropH);

    const resultado: ImagemCabecalhoPdf = {
      dataUrl: cropCanvas.toDataURL('image/png'),
      larguraPx: cropW,
      alturaPx: cropH,
    };
    cacheImagemCabecalhoPdf = resultado;
    return resultado;
  } catch {
    return null;
  }
}

export function desenharLogoInstagramPdf(
  doc: jsPDF,
  x: number,
  yTop: number,
  tamanho = 7.2,
  corRgb: [number, number, number] = [100, 116, 139]
) {
  const r = tamanho * 0.28;
  const docVetorial = doc as unknown as {
    roundedRect?: (
      rx: number,
      ry: number,
      rw: number,
      rh: number,
      radX: number,
      radY: number,
      style?: string | null
    ) => void;
    circle?: (cx: number, cy: number, radius: number, style?: string | null) => void;
  };

  doc.setDrawColor(corRgb[0], corRgb[1], corRgb[2]);
  doc.setFillColor(corRgb[0], corRgb[1], corRgb[2]);
  doc.setLineWidth(Math.max(0.6, tamanho * 0.1));

  if (typeof docVetorial.roundedRect === 'function') {
    docVetorial.roundedRect(x, yTop, tamanho, tamanho, r, r, 'S');
  } else {
    doc.rect(x, yTop, tamanho, tamanho, 'S');
  }

  if (typeof docVetorial.circle === 'function') {
    docVetorial.circle(x + tamanho / 2, yTop + tamanho / 2, tamanho * 0.23, 'S');
    docVetorial.circle(x + tamanho * 0.74, yTop + tamanho * 0.26, tamanho * 0.065, 'F');
  }
}

export function gerarPdfEsquematizado(
  dados: DadosExportacaoPreparados,
  cabecalhoImagem?: ImagemCabecalhoPdf | null
): Blob {
  const {
    codigo,
    cores,
    artigosFiltrados,
    grifosPorArtigo,
    anotacoesPorArtigo,
    opcoes,
    cadernoMeta,
  } = dados;
  const mapaCores = new Map(cores.map((c) => [c.id, c]));
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const larguraPagina = doc.internal.pageSize.getWidth();
  const alturaPagina = doc.internal.pageSize.getHeight();
  const rotuloArtigoPdf = (art: Artigo): string => {
    const base = formatarRotuloUnidade(art);
    const sigla = cadernoMeta?.siglasPorCodigoId?.[art.codigoId];
    return sigla ? `${sigla} · ${base}` : base;
  };

  const margemX = 34;
  const margemTopo = 42;
  const margemRodape = 38;
  const limiteY = alturaPagina - margemRodape;
  const gapColunas = 18;
  const larguraTotal = larguraPagina - margemX * 2;
  const larguraColuna = (larguraTotal - gapColunas) / 2;
  const xCentroDivisor = margemX + larguraColuna + gapColunas / 2;

  const aplicarOpacidadePdf = (opacidade: number) => {
    const docComEstado = doc as unknown as { setGState?: (estado: unknown) => void };
    if (typeof docComEstado.setGState === 'function' && typeof GState === 'function') {
      docComEstado.setGState(new GState({ opacity: opacidade }));
    }
  };

  let y = 26;
  const tamanhoIconeInsta = 7.2;
  const gapIconeInsta = 3;
  const desenharHandleInstagramPdf = (
    xInicio: number,
    yBaseline: number,
    fontSize: number,
    corRgb: [number, number, number]
  ): number => {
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
    return larguraTotalBloco;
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

  // CABEÇALHO DISCRETO (opacidade reduzida): logo à esquerda, site + Instagram à direita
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

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(30, 58, 138);
    doc.text(cadernoMeta ? 'CADERNO ESPECÍFICO' : 'CADERNO ESQUEMATIZADO', margemX, y);
    y += 16;
  } else {
    y = 40;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(71, 85, 105);
    doc.text(
      cadernoMeta ? 'ESTUDO DE LEI SECA · CADERNO ESPECÍFICO' : 'LEI SECA · CADERNO ESQUEMATIZADO',
      margemX,
      y
    );
    desenharIdentificacaoCabecalhoDireita(y - 2);
    aplicarOpacidadePdf(1);
    // Espaço de pelo menos duas linhas (~30pt) entre o cabeçalho e o restante do conteúdo
    y += 30;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(15, 23, 42);
  const tituloLinhas = doc.splitTextToSize(cadernoMeta?.nome || codigo.nome, larguraTotal);
  doc.text(tituloLinhas, margemX, y);
  y += tituloLinhas.length * 19 + 2;

  if (cadernoMeta?.descricao) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(9.5);
    doc.setTextColor(51, 65, 85);
    const descLinhas = doc.splitTextToSize(cadernoMeta.descricao, larguraTotal);
    doc.text(descLinhas, margemX, y);
    y += descLinhas.length * 11.5 + 3;
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  const textoMetaCapa = cadernoMeta
    ? `Caderno específico  ·  Exportado em ${formatarDataBR(Date.now())}  ·  Artigos incluídos: ${artigosFiltrados.length}${
        cadernoMeta.notasLivres.length > 0
          ? `  ·  Anotações do caderno: ${cadernoMeta.notasLivres.length}`
          : ''
      }`
    : `Sigla: ${codigo.sigla}  ·  Exportado em ${formatarDataBR(Date.now())}  ·  Total de artigos incluídos: ${artigosFiltrados.length}`;
  doc.text(textoMetaCapa, margemX, y);
  y += 12;

  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.75);
  doc.line(margemX, y, margemX + larguraTotal, y);
  y += 22;

  let topoColunaAtual = y;
  let colunaAtual: 0 | 1 = 0;

  const xColuna = (col: 0 | 1): number =>
    col === 0 ? margemX : margemX + larguraColuna + gapColunas;

  const desenharDivisorColunas = (yInicio: number) => {
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.5);
    doc.line(xCentroDivisor, yInicio, xCentroDivisor, limiteY);
  };

  if (limiteY - topoColunaAtual < 72) {
    doc.addPage();
    topoColunaAtual = margemTopo;
  }

  y = topoColunaAtual;
  desenharDivisorColunas(topoColunaAtual);

  const avancarColunaOuPagina = () => {
    if (colunaAtual === 0) {
      colunaAtual = 1;
      y = topoColunaAtual;
    } else {
      doc.addPage();
      colunaAtual = 0;
      topoColunaAtual = margemTopo;
      y = topoColunaAtual;
      desenharDivisorColunas(topoColunaAtual);
    }
  };

  const garantirEspaco = (alturaNecessaria: number) => {
    if (y + alturaNecessaria > limiteY) {
      avancarColunaOuPagina();
    }
  };

  const desenharTextoMultilinha = (
    texto: string,
    offsetX: number,
    larguraMax: number,
    fontSize: number,
    lineHeight: number,
    estilo: 'normal' | 'bold' | 'italic' = 'normal',
    corTexto: [number, number, number] = [15, 23, 42],
    prefixoPrimeiraLinha = ''
  ) => {
    const larguraEfetiva = Math.max(40, larguraMax);
    const paragrafos = texto.replace(/\r\n?/g, '\n').split('\n');

    paragrafos.forEach((paragrafo, idxParagrafo) => {
      const linhaTexto =
        idxParagrafo === 0 && prefixoPrimeiraLinha
          ? `${prefixoPrimeiraLinha}${paragrafo}`
          : paragrafo;

      if (!linhaTexto.trim()) {
        garantirEspaco(lineHeight * 0.75);
        y += lineHeight * 0.75;
        return;
      }

      doc.setFont('helvetica', estilo);
      doc.setFontSize(fontSize);
      const subLinhas: string[] = doc.splitTextToSize(linhaTexto, larguraEfetiva);
      for (const ln of subLinhas) {
        garantirEspaco(lineHeight);
        doc.setFont('helvetica', estilo);
        doc.setFontSize(fontSize);
        doc.setTextColor(corTexto[0], corTexto[1], corTexto[2]);
        doc.text(ln, xColuna(colunaAtual) + offsetX, y);
        y += lineHeight;
      }
    });
  };

  const desenharRunsNoFluxo = (
    runs: Array<{
      texto: string;
      corHexBg: string | null;
      negrito?: boolean;
      italico?: boolean;
      sublinhado?: boolean;
      tachado?: boolean;
      codigo?: boolean;
      corTexto?: [number, number, number];
    }>,
    offsetX: number,
    larguraMax: number,
    fontSize = 9,
    lineHeight = 12,
    corTextoPadrao: [number, number, number] = [15, 23, 42],
    recuoContinuacao = 0
  ) => {
    const larguraEfetivaPrimeiraLinha = Math.max(40, larguraMax);
    const recuoCont = Math.max(0, Math.min(recuoContinuacao, larguraEfetivaPrimeiraLinha - 40));

    interface TokenLinha {
      texto: string;
      corHexBg: string | null;
      negrito: boolean;
      italico: boolean;
      sublinhado: boolean;
      tachado: boolean;
      codigo: boolean;
      corTexto: [number, number, number];
      largura: number;
    }

    let linhaAtual: TokenLinha[] = [];
    let larguraLinha = 0;
    let ehPrimeiraLinha = true;

    const larguraDisponivelAtual = () =>
      ehPrimeiraLinha ? larguraEfetivaPrimeiraLinha : larguraEfetivaPrimeiraLinha - recuoCont;

    const estiloFonteDeToken = (negrito: boolean, italico: boolean) =>
      negrito && italico ? 'bolditalic' : negrito ? 'bold' : italico ? 'italic' : 'normal';

    const flushLinha = () => {
      if (linhaAtual.length === 0) return;
      garantirEspaco(lineHeight);
      const xInicio = xColuna(colunaAtual) + offsetX + (ehPrimeiraLinha ? 0 : recuoCont);

      let cursorX = xInicio;
      for (const tok of linhaAtual) {
        const bgHex = tok.corHexBg || (tok.codigo ? '#f1f5f9' : null);
        if (bgHex && tok.texto.trim().length > 0) {
          const [r, g, b] = hexParaRgb(bgHex);
          doc.setFillColor(r, g, b);
          doc.rect(cursorX - 0.5, y - fontSize * 0.84, tok.largura + 1, fontSize * 1.15, 'F');
        }
        cursorX += tok.largura;
      }

      cursorX = xInicio;
      const gruposTexto: Array<{
        texto: string;
        x: number;
        largura: number;
        negrito: boolean;
        italico: boolean;
        sublinhado: boolean;
        tachado: boolean;
        corTexto: [number, number, number];
      }> = [];

      for (const tok of linhaAtual) {
        const ant = gruposTexto[gruposTexto.length - 1];
        if (
          ant &&
          ant.negrito === tok.negrito &&
          ant.italico === tok.italico &&
          ant.sublinhado === tok.sublinhado &&
          ant.tachado === tok.tachado &&
          ant.corTexto[0] === tok.corTexto[0] &&
          ant.corTexto[1] === tok.corTexto[1] &&
          ant.corTexto[2] === tok.corTexto[2]
        ) {
          ant.texto += tok.texto;
          ant.largura += tok.largura;
        } else {
          gruposTexto.push({
            texto: tok.texto,
            x: cursorX,
            largura: tok.largura,
            negrito: tok.negrito,
            italico: tok.italico,
            sublinhado: tok.sublinhado,
            tachado: tok.tachado,
            corTexto: tok.corTexto,
          });
        }
        cursorX += tok.largura;
      }

      for (const grp of gruposTexto) {
        doc.setFont('helvetica', estiloFonteDeToken(grp.negrito, grp.italico));
        doc.setFontSize(fontSize);
        doc.setTextColor(grp.corTexto[0], grp.corTexto[1], grp.corTexto[2]);
        doc.text(grp.texto, grp.x, y);

        if ((grp.sublinhado || grp.tachado) && grp.texto.trim().length > 0) {
          doc.setDrawColor(grp.corTexto[0], grp.corTexto[1], grp.corTexto[2]);
          doc.setLineWidth(0.5);
          if (grp.sublinhado) {
            doc.line(grp.x, y + 1.4, grp.x + grp.largura, y + 1.4);
          }
          if (grp.tachado) {
            doc.line(grp.x, y - fontSize * 0.3, grp.x + grp.largura, y - fontSize * 0.3);
          }
        }
      }

      y += lineHeight;
      linhaAtual = [];
      larguraLinha = 0;
      ehPrimeiraLinha = false;
    };

    const adicionarToken = (
      textoToken: string,
      corHexBg: string | null,
      negrito: boolean,
      italico: boolean,
      sublinhado: boolean,
      tachado: boolean,
      codigo: boolean,
      corTexto: [number, number, number]
    ) => {
      doc.setFont('helvetica', estiloFonteDeToken(negrito, italico));
      doc.setFontSize(fontSize);
      const larguraToken = doc.getTextWidth(textoToken);
      const ehEspaco = /^\s+$/.test(textoToken);

      if (linhaAtual.length === 0 && ehEspaco) return;

      if (linhaAtual.length > 0 && larguraLinha + larguraToken > larguraDisponivelAtual()) {
        flushLinha();
        if (ehEspaco) return;
      }

      const maxDisp = larguraDisponivelAtual();
      if (linhaAtual.length === 0 && larguraToken > maxDisp) {
        const pedacos: string[] = doc.splitTextToSize(textoToken, maxDisp);
        pedacos.forEach((pedaco, idxPedaco) => {
          doc.setFont('helvetica', estiloFonteDeToken(negrito, italico));
          doc.setFontSize(fontSize);
          const wPedaco = doc.getTextWidth(pedaco);
          linhaAtual.push({
            texto: pedaco,
            corHexBg,
            negrito,
            italico,
            sublinhado,
            tachado,
            codigo,
            corTexto,
            largura: wPedaco,
          });
          larguraLinha += wPedaco;
          if (idxPedaco < pedacos.length - 1) {
            flushLinha();
          }
        });
        return;
      }

      linhaAtual.push({
        texto: textoToken,
        corHexBg,
        negrito,
        italico,
        sublinhado,
        tachado,
        codigo,
        corTexto,
        largura: larguraToken,
      });
      larguraLinha += larguraToken;
    };

    for (const run of runs) {
      const partesPorQuebra = run.texto.replace(/\r\n?/g, '\n').split('\n');
      partesPorQuebra.forEach((parte, idxQuebra) => {
        if (idxQuebra > 0) {
          if (linhaAtual.length > 0) {
            flushLinha();
          } else {
            garantirEspaco(lineHeight * 0.75);
            y += lineHeight * 0.75;
            ehPrimeiraLinha = false;
          }
        }
        const tokens = parte.split(/(\s+)/).filter((t) => t.length > 0);
        for (const token of tokens) {
          adicionarToken(
            token,
            run.corHexBg,
            !!run.negrito,
            !!run.italico,
            !!run.sublinhado,
            !!run.tachado,
            !!run.codigo,
            run.corTexto || corTextoPadrao
          );
        }
      });
    }

    flushLinha();
  };

  const desenharBlocosRicosNota = (
    nota: Pick<Anotacao, 'conteudoHtml' | 'conteudoTexto'>,
    offsetX: number,
    larguraMax: number,
    fontSize: number,
    lineHeight: number,
    corTexto: [number, number, number],
    opcoesNota?: {
      prefixoPrimeiroBloco?: { texto: string; negrito?: boolean; italico?: boolean };
      italicoPadrao?: boolean;
    }
  ) => {
    const blocos = extrairBlocosRicosDeNota(nota);
    if (blocos.length === 0) return;

    let prefixoConsumido = false;

    for (const bloco of blocos) {
      if (bloco.tipo === 'linha_vazia') {
        garantirEspaco(lineHeight * 0.65);
        y += lineHeight * 0.65;
        continue;
      }

      const recuoExtra =
        bloco.tipo === 'item_lista'
          ? 6 + Math.min(bloco.nivelLista ?? 0, 3) * 10
          : bloco.tipo === 'citacao'
          ? 8
          : 0;
      const xBloco = offsetX + recuoExtra;
      const largBloco = Math.max(40, larguraMax - recuoExtra);

      const runsFluxo: Array<{
        texto: string;
        corHexBg: string | null;
        negrito?: boolean;
        italico?: boolean;
        sublinhado?: boolean;
        tachado?: boolean;
        codigo?: boolean;
        corTexto?: [number, number, number];
      }> = [];

      let recuoContinuacao = 0;

      if (!prefixoConsumido && opcoesNota?.prefixoPrimeiroBloco) {
        prefixoConsumido = true;
        runsFluxo.push({
          texto: opcoesNota.prefixoPrimeiroBloco.texto,
          corHexBg: null,
          negrito: opcoesNota.prefixoPrimeiroBloco.negrito,
          italico: opcoesNota.prefixoPrimeiroBloco.italico,
          corTexto,
        });
        if (bloco.tipo !== 'item_lista') {
          doc.setFont(
            'helvetica',
            opcoesNota.prefixoPrimeiroBloco.negrito && opcoesNota.prefixoPrimeiroBloco.italico
              ? 'bolditalic'
              : opcoesNota.prefixoPrimeiroBloco.negrito
              ? 'bold'
              : opcoesNota.prefixoPrimeiroBloco.italico
              ? 'italic'
              : 'normal'
          );
          doc.setFontSize(fontSize);
          if (opcoesNota.prefixoPrimeiroBloco.texto === '• ') {
            recuoContinuacao = doc.getTextWidth('• ');
          }
        }
      }

      if (bloco.tipo === 'item_lista' && bloco.marcador) {
        runsFluxo.push({
          texto: bloco.marcador,
          corHexBg: null,
          negrito: !!bloco.ordenado,
          corTexto,
        });
        doc.setFont('helvetica', bloco.ordenado ? 'bold' : 'normal');
        doc.setFontSize(fontSize);
        recuoContinuacao += doc.getTextWidth(bloco.marcador);
      }

      for (const r of bloco.runs) {
        runsFluxo.push({
          texto: r.texto,
          corHexBg: null,
          negrito: r.negrito,
          italico: r.italico ?? (bloco.tipo === 'citacao' ? true : opcoesNota?.italicoPadrao),
          sublinhado: r.sublinhado,
          tachado: r.tachado,
          codigo: r.codigo,
          corTexto: bloco.tipo === 'citacao' ? [71, 85, 105] : corTexto,
        });
      }

      const yInicioBloco = y;
      desenharRunsNoFluxo(
        runsFluxo,
        xBloco,
        largBloco,
        fontSize,
        lineHeight,
        corTexto,
        recuoContinuacao
      );

      if (bloco.tipo === 'citacao' && y > yInicioBloco) {
        const xBarra = xColuna(colunaAtual) + offsetX + 3;
        doc.setDrawColor(148, 163, 184);
        doc.setLineWidth(1.2);
        doc.line(xBarra, yInicioBloco - fontSize * 0.75, xBarra, y - lineHeight + 2);
      }
    }
  };

  if (cadernoMeta && cadernoMeta.notasLivres.length > 0) {
    garantirEspaco(28);
    desenharTextoMultilinha(
      'Anotações e Resumos do Caderno',
      0,
      larguraColuna,
      10.5,
      13,
      'bold',
      [30, 58, 138]
    );
    y += 4;
    for (const notaLivre of cadernoMeta.notasLivres) {
      garantirEspaco(24);
      desenharTextoMultilinha(notaLivre.titulo, 0, larguraColuna, 9.5, 12, 'bold', [15, 23, 42]);
      desenharBlocosRicosNota(notaLivre, 4, larguraColuna - 4, 8.8, 11.5, [51, 65, 85]);
      if (notaLivre.jurisprudencia) {
        desenharTextoMultilinha(
          `Jurisprudência: ${notaLivre.jurisprudencia}`,
          4,
          larguraColuna - 4,
          8,
          10.5,
          'italic',
          [71, 85, 105]
        );
      }
      y += 6;
    }
    if (y + 10 <= limiteY) {
      const xLinha = xColuna(colunaAtual);
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.5);
      doc.line(xLinha, y, xLinha + larguraColuna, y);
      y += 10;
    }
  }

  if (opcoes.agrupamento === 'por_cor') {
    const notasIncluidas = new Set<string>();
    for (const cor of cores) {
      const itens: Array<{ art: Artigo; grifo: Grifo; notas: Anotacao[] }> = [];
      const notasAvulsasCor: Array<{ art: Artigo; nota: Anotacao }> = [];
      for (const art of artigosFiltrados) {
        const gs = (grifosPorArtigo.get(art.id) || []).filter((g) => g.corId === cor.id);
        const ns = anotacoesPorArtigo.get(art.id) || [];
        for (const g of gs) {
          const vinculadas = ns.filter((n) => n.grifoId === g.id);
          vinculadas.forEach((n) => notasIncluidas.add(n.id));
          itens.push({ art, grifo: g, notas: vinculadas });
        }
        for (const n of ns) {
          if (!n.grifoId && n.corId === cor.id) {
            notasIncluidas.add(n.id);
            notasAvulsasCor.push({ art, nota: n });
          }
        }
      }
      if (itens.length === 0 && notasAvulsasCor.length === 0) continue;

      garantirEspaco(28);
      const cabecalhoCor = cor.significado ? `${cor.nome} — ${cor.significado}` : cor.nome;
      desenharTextoMultilinha(cabecalhoCor, 0, larguraColuna, 10.5, 13, 'bold', [15, 23, 42]);
      y += 3;

      for (const item of itens) {
        const hier = formatarHierarquiaResumo(item.art.hierarquia);
        if (hier) {
          desenharTextoMultilinha(hier, 0, larguraColuna, 7.5, 9.5, 'normal', [100, 116, 139]);
        }
        desenharTextoMultilinha(
          `${rotuloArtigoPdf(item.art)}:`,
          0,
          larguraColuna,
          9,
          12,
          'bold',
          [15, 23, 42]
        );
        desenharRunsNoFluxo(
          [{ texto: item.grifo.trecho, corHexBg: cor.hexBg }],
          6,
          larguraColuna - 6,
          9,
          12
        );
        for (const n of item.notas) {
          desenharBlocosRicosNota(n, 8, larguraColuna - 8, 8.5, 11, [71, 85, 105], {
            prefixoPrimeiroBloco: { texto: 'Nota: ', negrito: true },
          });
          if (n.jurisprudencia) {
            desenharTextoMultilinha(
              `Jurisprudência: ${n.jurisprudencia}`,
              8,
              larguraColuna - 8,
              8,
              10.5,
              'italic',
              [100, 116, 139]
            );
          }
        }
        y += 6;
      }

      for (const av of notasAvulsasCor) {
        const hier = formatarHierarquiaResumo(av.art.hierarquia);
        if (hier) {
          desenharTextoMultilinha(hier, 0, larguraColuna, 7.5, 9.5, 'normal', [100, 116, 139]);
        }
        desenharTextoMultilinha(
          `${rotuloArtigoPdf(av.art)}:`,
          0,
          larguraColuna,
          9,
          12,
          'bold',
          [15, 23, 42]
        );
        if (av.nota.trechoSelecionado) {
          desenharTextoMultilinha(
            `Sobre "${av.nota.trechoSelecionado}":`,
            6,
            larguraColuna - 6,
            8,
            10.5,
            'italic',
            [100, 116, 139]
          );
        }
        desenharBlocosRicosNota(av.nota, 8, larguraColuna - 8, 8.5, 11, [71, 85, 105], {
          prefixoPrimeiroBloco: { texto: 'Nota: ', negrito: true },
        });
        if (av.nota.jurisprudencia) {
          desenharTextoMultilinha(
            `Jurisprudência: ${av.nota.jurisprudencia}`,
            8,
            larguraColuna - 8,
            8,
            10.5,
            'italic',
            [100, 116, 139]
          );
        }
        y += 6;
      }
      y += 4;
    }

    const notasSemCor: Array<{ art: Artigo; nota: Anotacao }> = [];
    for (const art of artigosFiltrados) {
      const ns = anotacoesPorArtigo.get(art.id) || [];
      for (const n of ns) {
        if (!notasIncluidas.has(n.id)) {
          notasSemCor.push({ art, nota: n });
        }
      }
    }
    if (notasSemCor.length > 0) {
      garantirEspaco(28);
      desenharTextoMultilinha('Anotações gerais', 0, larguraColuna, 10.5, 13, 'bold', [15, 23, 42]);
      y += 3;
      for (const item of notasSemCor) {
        const hier = formatarHierarquiaResumo(item.art.hierarquia);
        if (hier) {
          desenharTextoMultilinha(hier, 0, larguraColuna, 7.5, 9.5, 'normal', [100, 116, 139]);
        }
        desenharTextoMultilinha(
          `${rotuloArtigoPdf(item.art)}:`,
          0,
          larguraColuna,
          9,
          12,
          'bold',
          [15, 23, 42]
        );
        if (item.nota.trechoSelecionado) {
          desenharTextoMultilinha(
            `Sobre "${item.nota.trechoSelecionado}":`,
            6,
            larguraColuna - 6,
            8,
            10.5,
            'italic',
            [100, 116, 139]
          );
        }
        desenharBlocosRicosNota(item.nota, 8, larguraColuna - 8, 8.5, 11, [71, 85, 105], {
          prefixoPrimeiroBloco: { texto: 'Nota: ', negrito: true },
        });
        if (item.nota.jurisprudencia) {
          desenharTextoMultilinha(
            `Jurisprudência: ${item.nota.jurisprudencia}`,
            8,
            larguraColuna - 8,
            8,
            10.5,
            'italic',
            [100, 116, 139]
          );
        }
        y += 6;
      }
    }
  } else {

  for (const art of artigosFiltrados) {
    const gs = grifosPorArtigo.get(art.id) || [];
    const ns = anotacoesPorArtigo.get(art.id) || [];
    garantirEspaco(34);

    const hier = formatarHierarquiaResumo(art.hierarquia);
    if (hier) {
      desenharTextoMultilinha(hier, 0, larguraColuna, 7.5, 9.5, 'normal', [100, 116, 139]);
    }

    const tituloItem = `${rotuloArtigoPdf(art)}${
      art.epigrafe && art.tipoUnidade !== 'secao' ? ` — ${art.epigrafe}` : ''
    }`;
    desenharTextoMultilinha(tituloItem, 0, larguraColuna, 10, 12.5, 'bold', [15, 23, 42]);
    y += 2;

    if (opcoes.somenteTrechosGrifados || !opcoes.incluirTextoIntegral) {
      const mapaBlocos = new Map(art.blocos.map((b) => [b.id, b]));
      for (const g of gs) {
        const cor = mapaCores.get(g.corId);
        const bloco = mapaBlocos.get(g.blocoId);
        const runsTrecho: Array<{ texto: string; corHexBg: string | null; negrito?: boolean }> = [];
        if (bloco && bloco.tipo !== 'caput' && art.tipoUnidade !== 'secao') {
          runsTrecho.push({ texto: `${bloco.rotulo} · `, corHexBg: null, negrito: true });
        }
        runsTrecho.push({ texto: g.trecho, corHexBg: cor?.hexBg || '#fef08a' });
        desenharRunsNoFluxo(runsTrecho, 4, larguraColuna - 4, 9, 12);
        y += 3;
      }
    } else {
      for (const bloco of art.blocos) {
        const recuoBloco = Math.min(bloco.nivel * 8, 24);
        const largBloco = larguraColuna - recuoBloco;
        const gsBloco = gs.filter((g) => g.blocoId === bloco.id);

        const runsBloco: Array<{ texto: string; corHexBg: string | null; negrito?: boolean }> = [];
        if (bloco.tipo !== 'caput' && art.tipoUnidade !== 'secao') {
          runsBloco.push({ texto: `${bloco.rotulo} `, corHexBg: null, negrito: true });
        }

        if (gsBloco.length === 0) {
          runsBloco.push({ texto: bloco.texto, corHexBg: null });
        } else {
          const segs = segmentarTextoComGrifoFallback(bloco.texto, gsBloco);
          for (const seg of segs) {
            const cor = seg.corId ? mapaCores.get(seg.corId) : null;
            runsBloco.push({ texto: seg.texto, corHexBg: cor?.hexBg || null });
          }
        }

        desenharRunsNoFluxo(runsBloco, recuoBloco, largBloco, 9, 12);
        y += 2.5;
      }
    }

    if (ns.length > 0) {
      garantirEspaco(20);
      y += 2;
      desenharTextoMultilinha(
        'Anotações vinculadas:',
        4,
        larguraColuna - 4,
        8.5,
        11,
        'bold',
        [30, 58, 138]
      );
      for (const n of ns) {
        if (n.trechoSelecionado) {
          desenharTextoMultilinha(
            `Sobre "${n.trechoSelecionado}":`,
            6,
            larguraColuna - 6,
            8,
            10.5,
            'italic',
            [100, 116, 139]
          );
        }
        desenharBlocosRicosNota(n, 8, larguraColuna - 8, 8.5, 11, [51, 65, 85], {
          prefixoPrimeiroBloco: { texto: '• ' },
        });
        if (n.jurisprudencia) {
          desenharTextoMultilinha(
            `Jurisprudência: ${n.jurisprudencia}`,
            8,
            larguraColuna - 8,
            8,
            10.5,
            'italic',
            [71, 85, 105]
          );
        }
        y += 3;
      }
    }

    y += 5;
    if (y + 10 <= limiteY) {
      const xLinha = xColuna(colunaAtual);
      doc.setDrawColor(241, 245, 249);
      doc.setLineWidth(0.5);
      doc.line(xLinha, y, xLinha + larguraColuna, y);
      y += 9;
    } else {
      y += 4;
    }
  }
  }

  // Cabeçalho discreto nas páginas 2+ e rodapé inferior com site, Instagram e total de páginas em todas as páginas
  const docPaginado = doc as unknown as {
    getNumberOfPages?: () => number;
    setPage?: (pagina: number) => void;
  };
  const totalPaginas =
    typeof docPaginado.getNumberOfPages === 'function'
      ? Math.max(1, docPaginado.getNumberOfPages())
      : 1;

  for (let numeroPagina = 1; numeroPagina <= totalPaginas; numeroPagina++) {
    if (typeof docPaginado.setPage === 'function') {
      docPaginado.setPage(numeroPagina);
    }

    if (numeroPagina > 1) {
      aplicarOpacidadePdf(0.45);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(100, 116, 139);
      doc.text(
        cadernoMeta
          ? `Estudo de Lei Seca · ${cadernoMeta.nome.slice(0, 40)}`
          : `Lei Seca · ${codigo.sigla || codigo.nome}`,
        margemX,
        22
      );

      const wInsta = tamanhoIconeInsta + gapIconeInsta + doc.getTextWidth(INSTAGRAM_HANDLE);
      const sepHeader = '  ·  ';
      const wSepH = doc.getTextWidth(sepHeader);
      const wSiteH = doc.getTextWidth(SITE_LABEL);
      const xSiteH = margemX + larguraTotal - wInsta - wSepH - wSiteH;

      doc.text(SITE_LABEL, xSiteH, 22);
      if (typeof doc.link === 'function') {
        doc.link(xSiteH, 14, wSiteH, 11, { url: SITE_URL });
      }
      doc.text(sepHeader, xSiteH + wSiteH, 22);
      desenharHandleInstagramPdf(xSiteH + wSiteH + wSepH, 22, 7.5, [100, 116, 139]);

      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.4);
      doc.line(margemX, 28, margemX + larguraTotal, 28);
      aplicarOpacidadePdf(1);
    }

    // Rodapé inferior: link do site + logo do Instagram/@handle à esquerda e contagem de páginas à direita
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
    doc.text(
      `Página ${numeroPagina} de ${totalPaginas}`,
      margemX + larguraTotal,
      yTextoRodape,
      { align: 'right' }
    );
  }

  return doc.output('blob');
}

function segmentarTextoComGrifoFallback(
  texto: string,
  grifos: Grifo[]
): Array<{ texto: string; corId: string | null }> {
  const segs = segmentarTextoComGrifos(texto, grifos);
  return segs.map((s) => ({
    texto: s.texto,
    corId: s.grifos[0]?.corId || null,
  }));
}

export async function gerarDocxEsquematizado(dados: DadosExportacaoPreparados): Promise<Blob> {
  const {
    codigo,
    cores,
    artigosFiltrados,
    grifosPorArtigo,
    anotacoesPorArtigo,
    opcoes,
    cadernoMeta,
  } = dados;
  const mapaCores = new Map(cores.map((c) => [c.id, c]));
  const children: Paragraph[] = [];
  const rotuloArtigoDocx = (art: Artigo): string => {
    const base = formatarRotuloUnidade(art);
    const sigla = cadernoMeta?.siglasPorCodigoId?.[art.codigoId];
    return sigla ? `${sigla} · ${base}` : base;
  };

  children.push(
    new Paragraph({
      text: cadernoMeta ? cadernoMeta.nome : `${codigo.nome} (${codigo.sigla})`,
      heading: HeadingLevel.TITLE,
    }),
    ...(cadernoMeta?.descricao
      ? [
          new Paragraph({
            children: [
              new TextRun({
                text: cadernoMeta.descricao,
                italics: true,
                color: '334155',
              }),
            ],
          }),
        ]
      : []),
    new Paragraph({
      children: [
        new TextRun({
          text: cadernoMeta
            ? `Caderno específico exportado via Estudo de Lei Seca em ${formatarDataBR(Date.now())} · ${artigosFiltrados.length} artigo(s)`
            : `Exportado via Estudo de Lei Seca em ${formatarDataBR(Date.now())} · ${artigosFiltrados.length} artigo(s)`,
          italics: true,
          color: '475569',
        }),
      ],
    }),
    new Paragraph({ text: '' })
  );

  const criarParagrafosDocxNota = (
    nota: Pick<Anotacao, 'conteudoHtml' | 'conteudoTexto'>,
    opcoesDocx: {
      corHex: string;
      sizeHalfPt: number;
      recuoBaseTwips?: number;
      bulletPorPadrao?: boolean;
      prefixoRuns?: TextRun[];
      sufixoRuns?: TextRun[];
    }
  ): Paragraph[] => {
    const blocos = extrairBlocosRicosDeNota(nota);
    if (blocos.length === 0) return [];

    const paragrafos: Paragraph[] = [];
    let primeiroBloco = true;

    for (let idx = 0; idx < blocos.length; idx++) {
      const bloco = blocos[idx];
      if (bloco.tipo === 'linha_vazia') {
        paragrafos.push(new Paragraph({ text: '' }));
        continue;
      }

      const runs: TextRun[] = [];
      if (primeiroBloco && opcoesDocx.prefixoRuns) {
        runs.push(...opcoesDocx.prefixoRuns);
      }

      if (bloco.tipo === 'item_lista' && bloco.ordenado) {
        runs.push(
          new TextRun({
            text: `${bloco.indiceOrdenado ?? 1}. `,
            bold: true,
            size: opcoesDocx.sizeHalfPt,
            color: opcoesDocx.corHex,
          })
        );
      }

      for (const r of bloco.runs) {
        runs.push(
          new TextRun({
            text: r.texto,
            bold: r.negrito || undefined,
            italics: r.italico || (bloco.tipo === 'citacao' ? true : undefined),
            underline: r.sublinhado ? {} : undefined,
            strike: r.tachado || undefined,
            font: r.codigo ? 'Courier New' : undefined,
            size: opcoesDocx.sizeHalfPt,
            color: bloco.tipo === 'citacao' ? '475569' : opcoesDocx.corHex,
          })
        );
      }

      const ehUltimoBloco = idx === blocos.length - 1;
      if (ehUltimoBloco && opcoesDocx.sufixoRuns) {
        runs.push(...opcoesDocx.sufixoRuns);
      }

      const usarBullet =
        (bloco.tipo === 'item_lista' && !bloco.ordenado) ||
        (primeiroBloco && opcoesDocx.bulletPorPadrao && bloco.tipo !== 'item_lista');

      const recuoExtra =
        bloco.tipo === 'item_lista' && bloco.ordenado
          ? 360 * ((bloco.nivelLista ?? 0) + 1)
          : bloco.tipo === 'citacao'
          ? 480
          : 0;
      const recuoTotal = (opcoesDocx.recuoBaseTwips ?? 0) + recuoExtra;

      paragrafos.push(
        new Paragraph({
          ...(usarBullet
            ? { bullet: { level: Math.min(bloco.nivelLista ?? 0, 3) } }
            : recuoTotal > 0
            ? { indent: { left: recuoTotal } }
            : {}),
          children: runs,
        })
      );

      primeiroBloco = false;
    }

    return paragrafos;
  };

  if (cadernoMeta && cadernoMeta.notasLivres.length > 0) {
    children.push(
      new Paragraph({
        text: 'Anotações e Resumos do Caderno',
        heading: HeadingLevel.HEADING_2,
      })
    );
    for (const notaLivre of cadernoMeta.notasLivres) {
      children.push(
        new Paragraph({
          text: notaLivre.titulo,
          heading: HeadingLevel.HEADING_3,
        })
      );
      children.push(
        ...criarParagrafosDocxNota(notaLivre, {
          corHex: '334155',
          sizeHalfPt: 22,
        })
      );
      if (notaLivre.jurisprudencia) {
        children.push(
          new Paragraph({
            children: [
              new TextRun({
                text: `Jurisprudência: ${notaLivre.jurisprudencia}`,
                italics: true,
                size: 18,
                color: '475569',
              }),
            ],
          })
        );
      }
    }
    children.push(new Paragraph({ text: '' }));
  }

  for (const art of artigosFiltrados) {
    const gs = grifosPorArtigo.get(art.id) || [];
    const ns = anotacoesPorArtigo.get(art.id) || [];
    const hier = formatarHierarquiaResumo(art.hierarquia);

    if (hier) {
      children.push(
        new Paragraph({
          children: [new TextRun({ text: hier, size: 18, color: '64748B', italics: true })],
        })
      );
    }

    children.push(
      new Paragraph({
        text: `${rotuloArtigoDocx(art)}${
          art.epigrafe && art.tipoUnidade !== 'secao' ? ` — ${art.epigrafe}` : ''
        }`,
        heading: HeadingLevel.HEADING_2,
      })
    );

    if (opcoes.somenteTrechosGrifados || !opcoes.incluirTextoIntegral) {
      for (const g of gs) {
        children.push(
          new Paragraph({
            children: [
              new TextRun({
                text: g.trecho,
                highlight: corParaDocxHighlight(g.corId),
              }),
            ],
          })
        );
      }
    } else {
      for (const bloco of art.blocos) {
        const gsBloco = gs.filter((g) => g.blocoId === bloco.id);
        const segs = segmentarTextoComGrifos(bloco.texto, gsBloco);
        const runs: TextRun[] = [];
        if (bloco.tipo !== 'caput') {
          if (art.tipoUnidade !== 'secao') {
            runs.push(new TextRun({ text: `${bloco.rotulo} `, bold: true }));
          }
        } else if (!art.tipoUnidade || art.tipoUnidade === 'artigo') {
          runs.push(new TextRun({ text: `Art. ${art.numero}. `, bold: true }));
        } else if (art.tipoUnidade !== 'secao') {
          runs.push(new TextRun({ text: `${bloco.rotulo}: `, bold: true }));
        }
        for (const s of segs) {
          runs.push(
            new TextRun({
              text: s.texto,
              highlight: s.grifos[0] ? corParaDocxHighlight(s.grifos[0].corId) : undefined,
            })
          );
        }
        children.push(
          new Paragraph({
            indent: { left: bloco.nivel * 360 },
            children: runs,
          })
        );
      }
    }

    if (ns.length > 0) {
      children.push(
        new Paragraph({
          children: [new TextRun({ text: 'Anotações:', bold: true, size: 20 })],
        })
      );
      for (const n of ns) {
        const c = n.corId ? mapaCores.get(n.corId) : null;
        const prefixoRuns = n.trechoSelecionado
          ? [
              new TextRun({
                text: `[${n.trechoSelecionado}] `,
                italics: true,
                size: 20,
                color: '64748B',
              }),
            ]
          : undefined;
        const sufixoRuns = c
          ? [
              new TextRun({
                text: ` (${c.nome})`,
                size: 18,
                color: '64748B',
              }),
            ]
          : undefined;

        children.push(
          ...criarParagrafosDocxNota(n, {
            corHex: '334155',
            sizeHalfPt: 20,
            bulletPorPadrao: true,
            prefixoRuns,
            sufixoRuns,
          })
        );
        if (n.jurisprudencia) {
          children.push(
            new Paragraph({
              indent: { left: 720 },
              children: [
                new TextRun({
                  text: `Jurisprudência: ${n.jurisprudencia}`,
                  italics: true,
                  size: 18,
                  color: '475569',
                }),
              ],
            })
          );
        }
      }
    }
  }

  const criarIconeInstagramDocxPng = (corHex: string): string | null => {
    if (typeof document === 'undefined') return null;
    try {
      const c = document.createElement('canvas');
      c.width = 32;
      c.height = 32;
      const ctx = c.getContext('2d');
      if (!ctx) return null;
      ctx.strokeStyle = corHex;
      ctx.fillStyle = corHex;
      ctx.lineWidth = 2.6;

      // Contorno arredondado da câmera do Instagram
      const x = 4;
      const y = 4;
      const w = 24;
      const h = 24;
      const r = 6.5;
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.lineTo(x + w - r, y);
      ctx.quadraticCurveTo(x + w, y, x + w, y + r);
      ctx.lineTo(x + w, y + h - r);
      ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
      ctx.lineTo(x + r, y + h);
      ctx.quadraticCurveTo(x, y + h, x, y + h - r);
      ctx.lineTo(x, y + r);
      ctx.quadraticCurveTo(x, y, x + r, y);
      ctx.closePath();
      ctx.stroke();

      // Lente central
      ctx.beginPath();
      ctx.arc(16, 16, 5.5, 0, Math.PI * 2);
      ctx.stroke();

      // Ponto superior direito
      ctx.beginPath();
      ctx.arc(22.4, 9.6, 1.7, 0, Math.PI * 2);
      ctx.fill();

      return c.toDataURL('image/png');
    } catch {
      return null;
    }
  };

  const iconeInstaCabecalhoDataUrl = criarIconeInstagramDocxPng('#94A3B8');
  const iconeInstaRodapeDataUrl = criarIconeInstagramDocxPng('#64748B');

  const criarLinkInstagramDocx = (
    corTextoHex: string,
    iconeDataUrl: string | null
  ): ExternalHyperlink =>
    new ExternalHyperlink({
      link: INSTAGRAM_URL,
      children: [
        ...(iconeDataUrl
          ? [
              new ImageRun({
                type: 'png',
                data: iconeDataUrl,
                transformation: { width: 9, height: 9 },
                altText: {
                  name: 'Instagram',
                  title: 'Instagram',
                  description: 'Logo do Instagram',
                },
              }),
              new TextRun({ text: ' ', size: 16, color: corTextoHex }),
            ]
          : []),
        new TextRun({
          text: INSTAGRAM_HANDLE,
          size: 16,
          color: corTextoHex,
          underline: {},
        }),
      ],
    });

  const cabecalhoDocx = new Header({
    children: [
      new Paragraph({
        tabStops: [{ type: TabStopType.RIGHT, position: TabStopPosition.MAX }],
        children: [
          new TextRun({
            text: cadernoMeta
              ? `Estudo de Lei Seca · ${cadernoMeta.nome.slice(0, 40)}`
              : `Lei Seca · ${codigo.sigla || codigo.nome}`,
            size: 16,
            color: '94A3B8',
          }),
          new TextRun({ children: [new Tab()], size: 16, color: '94A3B8' }),
          new ExternalHyperlink({
            link: SITE_URL,
            children: [
              new TextRun({
                text: SITE_LABEL,
                size: 16,
                color: '94A3B8',
                underline: {},
              }),
            ],
          }),
          new TextRun({ text: '  ·  ', size: 16, color: 'CBD5E1' }),
          criarLinkInstagramDocx('94A3B8', iconeInstaCabecalhoDataUrl),
        ],
      }),
    ],
  });

  const rodapeDocx = new Footer({
    children: [
      new Paragraph({
        tabStops: [{ type: TabStopType.RIGHT, position: TabStopPosition.MAX }],
        children: [
          new ExternalHyperlink({
            link: SITE_URL,
            children: [
              new TextRun({
                text: SITE_LABEL,
                size: 16,
                color: '64748B',
                underline: {},
              }),
            ],
          }),
          new TextRun({ text: '  ·  ', size: 16, color: '94A3B8' }),
          criarLinkInstagramDocx('64748B', iconeInstaRodapeDataUrl),
          new TextRun({ children: [new Tab()], size: 16, color: '64748B' }),
          new TextRun({
            children: ['Página ', PageNumber.CURRENT, ' de ', PageNumber.TOTAL_PAGES],
            size: 16,
            color: '64748B',
          }),
        ],
      }),
    ],
  });

  const doc = new Document({
    sections: [
      {
        headers: { default: cabecalhoDocx },
        footers: { default: rodapeDocx },
        children,
      },
    ],
  });
  return Packer.toBlob(doc);
}
