import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type Request, type Response } from 'express';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const REQUEST_TIMEOUT_MS = 25_000;
const MAX_RESPONSE_BYTES = 15 * 1024 * 1024; // 15 MB

const REGEX_URN_VALIDA = /^urn:lex:br:[a-z0-9.:;_-]{3,180}$/i;
const REGEX_BINARIO_ID = /^[A-Za-z0-9-]{6,80}$/;
const REGEX_CONTENT_URL_PERMITIDA =
  /^https:\/\/normas\.leg\.br\/api\/(?:public\/)?binario\/([A-Za-z0-9-]{6,80})\/texto$/i;

interface NormasEncodingItem {
  version?: string;
  additionalType?: string;
  inLanguage?: string;
  contentUrl?: string;
  encodingFormat?: string;
  name?: string;
  datePublished?: string;
  '@id'?: string;
}

interface NormasDetalhePayload {
  name?: string;
  headline?: string;
  alternateName?: string;
  dateModified?: string;
  datePublished?: string;
  legislationDate?: string;
  '@id'?: string;
  encoding?: NormasEncodingItem[];
}

interface DadosAbertosPublicacao {
  tipo?: string;
  dispositivo?: string;
  dataAtualizacao?: string;
  temTexto?: string;
}

interface DadosAbertosVideItem {
  dispositivo?: string;
  comentario?: string;
}

interface DadosAbertosVide {
  datAssinatura?: string;
  nomeNormaPosterior?: string;
  datapub?: string;
  comentario?: string;
  nota?: string;
  itens?: {
    item?: DadosAbertosVideItem | DadosAbertosVideItem[] | null;
  } | null;
}

interface DadosAbertosPayload {
  DetalheDocumento?: {
    documentos?: {
      documento?: Array<{
        dataAtualizacao?: string;
        identificacao?: {
          normaNome?: string;
          norma?: string;
          apelido?: string;
          urlDocumento?: string;
          descricao?: string;
        };
        publicacoes?: {
          publicacao?: DadosAbertosPublicacao[];
        };
        vides?: {
          vide?: DadosAbertosVide | DadosAbertosVide[] | null;
        } | null;
      }>;
    };
  };
}

interface AlteracaoSenadoApi {
  norma: string;
  dataAssinatura: string;
  dataPublicacao: string;
  dispositivo: string;
  operacao: string;
  tipo: 'adicionado' | 'revogado' | 'alterado';
  nota?: string;
}

interface SigenSearchHit {
  content?: {
    urn?: string;
    nome?: string;
    ementa?: string;
    apelido?: string[];
    norma?: string;
    tipo?: string;
    vigencia?: string;
    status?: string[];
    dataAssinatura?: string;
  };
}

interface SigenCatalogoPayload {
  totalHits?: number;
  searchHits?: SigenSearchHit[];
}

async function fetchSeguroTexto(url: string, accept: string): Promise<{ status: number; body: string; headers: Headers }> {
  const res = await fetch(url, {
    headers: {
      Accept: accept,
      'User-Agent': 'LeiSecaEstudo/1.0 (+https://legis.senado.leg.br)',
    },
    redirect: 'error',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  const contentLengthHeader = res.headers.get('content-length');
  if (contentLengthHeader) {
    const declared = Number(contentLengthHeader);
    if (Number.isFinite(declared) && declared > MAX_RESPONSE_BYTES) {
      throw new Error('Documento excede o limite máximo suportado pelo servidor.');
    }
  }

  const buf = await res.arrayBuffer();
  if (buf.byteLength > MAX_RESPONSE_BYTES) {
    throw new Error('Documento excede o limite máximo suportado pelo servidor.');
  }

  return {
    status: res.status,
    body: new TextDecoder('utf-8').decode(buf),
    headers: res.headers,
  };
}

function selecionarMelhorEncoding(encodings: NormasEncodingItem[] = []): NormasEncodingItem | null {
  const emPortugues = encodings.filter((e) => !e.inLanguage || e.inLanguage.toLowerCase() === 'pt');
  const candidatos = emPortugues.length > 0 ? emPortugues : encodings;

  const comTextoUrl = candidatos.filter(
    (e) => typeof e.contentUrl === 'string' && REGEX_CONTENT_URL_PERMITIDA.test(e.contentUrl)
  );
  if (comTextoUrl.length === 0) return null;

  return (
    comTextoUrl.find(
      (e) =>
        e.version?.toLowerCase() === 'current' &&
        e.additionalType === 'CompilacaoMonoVigente'
    ) ||
    comTextoUrl.find(
      (e) =>
        e.version?.toLowerCase() === 'current' &&
        e.additionalType === 'CompilacaoMonoVigenteNaCD'
    ) ||
    comTextoUrl.find((e) => e.version?.toLowerCase() === 'current') ||
    comTextoUrl.find((e) => e.additionalType === 'PublicacaoOriginal') ||
    comTextoUrl.find((e) => e.version?.toLowerCase() === 'original') ||
    comTextoUrl[0]
  );
}

function extrairDataAtualizacaoSenado(
  dadosAbertos: DadosAbertosPayload | null,
  normas: NormasDetalhePayload | null,
  encodingEscolhido: NormasEncodingItem | null
): string | undefined {
  const doc = dadosAbertos?.DetalheDocumento?.documentos?.documento?.[0];
  const pubs = doc?.publicacoes?.publicacao || [];

  const compilada =
    pubs.find((p) => p.tipo === 'ATMVA') ||
    pubs.find((p) => p.tipo === 'ATMVACD') ||
    pubs.find((p) => p.tipo?.startsWith('ATM') && p.tipo !== 'ATMVATRA') ||
    pubs.find((p) => p.temTexto === 'S' && p.tipo === 'PUB');

  const datas = [
    compilada?.dataAtualizacao,
    doc?.dataAtualizacao,
    normas?.dateModified,
  ].filter((d): d is string => typeof d === 'string' && d.trim().length > 0);

  if (datas.length > 0) {
    return datas[0];
  }

  const idMatch = encodingEscolhido?.['@id']?.match(/@(\d{4}-\d{2}-\d{2})~/);
  return idMatch ? idMatch[1] : normas?.legislationDate;
}

function limparTextoSimples(valor: unknown, max = 260): string {
  if (typeof valor !== 'string') return '';
  return valor.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

function classificarTipoAlteracaoSenado(
  operacao: string,
  comentarioVide: string
): 'adicionado' | 'revogado' | 'alterado' | null {
  const op = operacao.toLowerCase();
  const com = comentarioVide.toLowerCase();

  // Ignora meras referências cruzadas sem mudança normativa no texto
  if (
    com.includes('legislação correlata') ||
    op.includes('correlat') ||
    op === 'ressalva' ||
    op.includes('declarado constitucional')
  ) {
    return null;
  }

  if (
    op.includes('acréscimo') ||
    op.includes('acrescimo') ||
    op.includes('inclusão') ||
    op.includes('inclusao') ||
    op.includes('inserç') ||
    op.includes('incluíd') ||
    op.includes('incluid')
  ) {
    return 'adicionado';
  }

  if (
    op.includes('revoga') ||
    op.includes('supress') ||
    op.includes('não recepcion') ||
    op.includes('nao recepcion') ||
    op.includes('inconstitucionalidade') ||
    op.includes('suspens')
  ) {
    return 'revogado';
  }

  if (
    op.includes('altera') ||
    op.includes('renumera') ||
    op.includes('novo tratamento') ||
    op.includes('restaura') ||
    op.includes('regulament') ||
    com.includes('alteração') ||
    com.includes('alteracao') ||
    com.includes('novo tratamento') ||
    com.includes('regulamentação') ||
    com.includes('regulamentacao')
  ) {
    return 'alterado';
  }

  return null;
}

function parseDataBRParaOrdem(dataStr: string): number {
  const m = dataStr.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!m) return 0;
  return Number(`${m[3]}${m[2]}${m[1]}`);
}

function extrairAlteracoesLegislativasSenado(
  dadosAbertos: DadosAbertosPayload | null
): AlteracaoSenadoApi[] {
  const doc = dadosAbertos?.DetalheDocumento?.documentos?.documento?.[0];
  const rawVide = doc?.vides?.vide;
  if (!rawVide) return [];

  const vides = Array.isArray(rawVide) ? rawVide : [rawVide];
  const saida: Array<AlteracaoSenadoApi & { _ordem: number }> = [];

  for (const vide of vides) {
    const norma = limparTextoSimples(vide.nomeNormaPosterior, 180);
    if (!norma) continue;

    const dataAssinatura = limparTextoSimples(vide.datAssinatura, 20);
    const dataPublicacao = limparTextoSimples(vide.datapub, 20);
    const comentarioVide = limparTextoSimples(vide.comentario, 120);
    const nota = limparTextoSimples(vide.nota, 360);
    const rawItens = vide.itens?.item;
    const itens = Array.isArray(rawItens) ? rawItens : rawItens ? [rawItens] : [];

    if (itens.length === 0) {
      const tipoGeral = classificarTipoAlteracaoSenado('', comentarioVide);
      if (!tipoGeral) continue;
      const ordem = parseDataBRParaOrdem(dataPublicacao) || parseDataBRParaOrdem(dataAssinatura);
      saida.push({
        norma,
        dataAssinatura,
        dataPublicacao,
        dispositivo: 'Norma no todo',
        operacao: comentarioVide || 'Alteração',
        tipo: tipoGeral,
        ...(nota ? { nota } : {}),
        _ordem: ordem,
      });
      continue;
    }

    for (const item of itens) {
      const dispositivo = limparTextoSimples(item.dispositivo, 140);
      const operacao = limparTextoSimples(item.comentario, 120) || comentarioVide;
      const tipo = classificarTipoAlteracaoSenado(operacao, comentarioVide);
      if (!tipo || !dispositivo) continue;

      const ordem = parseDataBRParaOrdem(dataPublicacao) || parseDataBRParaOrdem(dataAssinatura);
      saida.push({
        norma,
        dataAssinatura,
        dataPublicacao,
        dispositivo,
        operacao,
        tipo,
        ...(nota ? { nota } : {}),
        _ordem: ordem,
      });
    }
  }

  saida.sort((a, b) => b._ordem - a._ordem);
  return saida.slice(0, 500).map(({ _ordem: _, ...rest }) => rest);
}

function ehUrnValida(urn: string): boolean {
  return REGEX_URN_VALIDA.test(urn) && !urn.includes('..');
}

export function criarAppServidor() {
  const app = express();
  app.disable('x-powered-by');

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // 1. Consulta metadados + versão compilada mais recente no Senado Federal / Normas.leg.br
  app.get('/api/senado/norma', async (req: Request, res: Response) => {
    const urn = typeof req.query.urn === 'string' ? req.query.urn.trim() : '';
    if (!ehUrnValida(urn)) {
      res.status(400).json({ erro: 'Identificador URN da norma inválido.' });
      return;
    }

    try {
      const urlNormas = `https://normas.leg.br/api/public/normas?urn=${encodeURIComponent(urn)}&tipo_documento=maior-detalhe`;
      const urlDadosAbertos = `https://legis.senado.leg.br/dadosabertos/legislacao/urn?urn=${encodeURIComponent(urn)}`;

      const [resNormas, resDadosAbertos] = await Promise.allSettled([
        fetchSeguroTexto(urlNormas, 'application/json'),
        fetchSeguroTexto(urlDadosAbertos, 'application/json'),
      ]);

      let normas: NormasDetalhePayload | null = null;
      if (resNormas.status === 'fulfilled' && resNormas.value.status === 200) {
        normas = JSON.parse(resNormas.value.body) as NormasDetalhePayload;
      }

      let dadosAbertos: DadosAbertosPayload | null = null;
      if (resDadosAbertos.status === 'fulfilled' && resDadosAbertos.value.status === 200) {
        dadosAbertos = JSON.parse(resDadosAbertos.value.body) as DadosAbertosPayload;
      }

      if (!normas) {
        res.status(502).json({
          erro: 'Não foi possível obter os metadados desta norma no portal oficial do Senado Federal.',
        });
        return;
      }

      const encoding = selecionarMelhorEncoding(normas.encoding || []);
      const binMatch = encoding?.contentUrl?.match(REGEX_CONTENT_URL_PERMITIDA);
      const binarioId = binMatch?.[1];

      if (!binarioId || !REGEX_BINARIO_ID.test(binarioId)) {
        res.status(404).json({
          erro: 'O texto compilado desta norma não está disponível em formato digital no momento.',
        });
        return;
      }

      const docSenado = dadosAbertos?.DetalheDocumento?.documentos?.documento?.[0];
      const dataAtualizacao = extrairDataAtualizacaoSenado(dadosAbertos, normas, encoding);
      const alteracoesLegislativas = extrairAlteracoesLegislativasSenado(dadosAbertos);

      res.json({
        urn,
        nome:
          docSenado?.identificacao?.normaNome ||
          normas.name ||
          normas.headline ||
          urn,
        norma: docSenado?.identificacao?.norma || normas.name || '',
        urlDocumento:
          docSenado?.identificacao?.urlDocumento ||
          `https://normas.leg.br/?urn=${encodeURIComponent(urn)}`,
        versaoTipo: encoding?.version || 'Current',
        tipoCompilacao: encoding?.additionalType || encoding?.name || 'Compilação oficial',
        dataAtualizacao: dataAtualizacao || null,
        binarioId,
        alteracoesLegislativas,
      });
    } catch (err) {
      console.error('[senado/norma] Erro:', err instanceof Error ? err.message : err);
      res.status(502).json({
        erro: 'Falha ao consultar o serviço do Senado Federal. Tente novamente em instantes.',
      });
    }
  });

  // 2. Baixa o texto HTML oficial compilado por ID binário validado
  app.get('/api/senado/texto/:binarioId', async (req: Request, res: Response) => {
    const binarioId =
      typeof req.params.binarioId === 'string' ? req.params.binarioId.trim() : '';
    if (!REGEX_BINARIO_ID.test(binarioId)) {
      res.status(400).json({ erro: 'Identificador do texto oficial inválido.' });
      return;
    }

    try {
      const urlBinario = `https://normas.leg.br/api/public/binario/${encodeURIComponent(binarioId)}/texto`;
      const resposta = await fetchSeguroTexto(urlBinario, 'text/html, text/plain;q=0.9, */*;q=0.8');

      if (resposta.status !== 200 || !resposta.body.trim()) {
        res.status(502).json({
          erro: 'O texto oficial desta norma retornou vazio ou indisponível no portal do Senado.',
        });
        return;
      }

      const hashConteudo = crypto
        .createHash('sha256')
        .update(resposta.body)
        .digest('hex')
        .slice(0, 24);

      const matchLastSaved = resposta.body.match(/<o:LastSaved>([^<]+)<\/o:LastSaved>/i);

      res.json({
        binarioId,
        html: resposta.body,
        hashConteudo,
        lastSaved: matchLastSaved?.[1] || null,
      });
    } catch (err) {
      console.error('[senado/texto] Erro:', err instanceof Error ? err.message : err);
      res.status(502).json({
        erro: 'Não foi possível baixar o texto integral do Senado Federal.',
      });
    }
  });

  // 3. Busca qualquer norma federal no catálogo oficial SIGEN do Senado Federal
  app.get('/api/senado/buscar', async (req: Request, res: Response) => {
    const qBruto = typeof req.query.q === 'string' ? req.query.q : '';
    const q = qBruto.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
    if (q.length < 2 || q.length > 120) {
      res.status(400).json({ erro: 'Informe entre 2 e 120 caracteres para pesquisar no Senado Federal.' });
      return;
    }

    const paginaRaw = Number(req.query.pagina ?? 0);
    const pagina = Number.isFinite(paginaRaw) ? Math.max(0, Math.min(20, Math.floor(paginaRaw))) : 0;

    try {
      const urlBusca = `https://legis.senado.leg.br/sigen/api/catalogo/basico?q=${encodeURIComponent(q)}&tamanhoPagina=15&pagina=${pagina}`;
      const resposta = await fetchSeguroTexto(urlBusca, 'application/json');
      if (resposta.status !== 200) {
        res.status(502).json({ erro: 'Busca no catálogo do Senado Federal indisponível no momento.' });
        return;
      }

      const payload = JSON.parse(resposta.body) as SigenCatalogoPayload;
      const itens = (payload.searchHits || [])
        .map((hit) => hit.content)
        .filter((c): c is NonNullable<typeof c> => !!c?.urn && REGEX_URN_VALIDA.test(c.urn))
        .map((c) => ({
          urn: c.urn!,
          nome: c.nome || c.norma || c.urn!,
          ementa: c.ementa || '',
          apelido: Array.isArray(c.apelido) ? c.apelido.filter(Boolean).join(' · ') : '',
          tipo: c.tipo || '',
          status: Array.isArray(c.status) ? c.status : [],
          dataAssinatura: c.dataAssinatura || '',
        }));

      res.json({
        total: payload.totalHits ?? itens.length,
        itens,
      });
    } catch (err) {
      console.error('[senado/buscar] Erro:', err instanceof Error ? err.message : err);
      res.status(502).json({
        erro: 'Falha ao pesquisar no catálogo oficial do Senado Federal.',
      });
    }
  });

  return app;
}

async function iniciarServidor() {
  const app = criarAppServidor();
  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const hmrDesativado =
      process.env.DISABLE_HMR === 'true' || Boolean(process.env.APPLET_ID);
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: hmrDesativado ? false : { server: httpServer },
        ...(hmrDesativado ? { ws: false } : {}),
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get(/^(?!\/api\/).*/, (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Servidor Lei Seca ativo em http://0.0.0.0:${PORT}`);
  });
}

// Evita iniciar listener ao importar criarAppServidor em testes
const executandoDireto =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (executandoDireto) {
  void iniciarServidor();
}
