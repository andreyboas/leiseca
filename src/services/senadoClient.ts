import { converterHtmlSenadoParaTextoLegal } from './senadoHtmlParser';

export interface AlteracaoNormaSenadoApi {
  norma: string;
  dataAssinatura: string;
  dataPublicacao: string;
  dispositivo: string;
  operacao: string;
  tipo: 'adicionado' | 'revogado' | 'alterado';
  nota?: string;
}

export interface MetadadosNormaSenado {
  urn: string;
  nome: string;
  norma: string;
  urlDocumento: string;
  versaoTipo: string;
  tipoCompilacao: string;
  dataAtualizacao: string | null;
  binarioId: string;
  alteracoesLegislativas?: AlteracaoNormaSenadoApi[];
}

export interface ResultadoDownloadSenado {
  metadados: MetadadosNormaSenado;
  textoLimpo: string;
  hashConteudo: string;
  lastSaved: string | null;
}

export interface ResultadoBuscaSenadoItem {
  urn: string;
  nome: string;
  ementa: string;
  apelido: string;
  tipo: string;
  status: string[];
  dataAssinatura: string;
}

async function lerErroResposta(res: Response, fallback: string): Promise<string> {
  try {
    const json = (await res.json()) as { erro?: string };
    if (json && typeof json.erro === 'string' && json.erro.trim()) {
      return json.erro.trim();
    }
  } catch {
    // Segue com mensagem padrão
  }
  return fallback;
}

export async function consultarMetadadosNormaSenado(urn: string): Promise<MetadadosNormaSenado> {
  const res = await fetch(`/api/senado/norma?urn=${encodeURIComponent(urn)}`, {
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) {
    throw new Error(
      await lerErroResposta(res, 'Não foi possível consultar a norma no Senado Federal.')
    );
  }
  return (await res.json()) as MetadadosNormaSenado;
}

export async function baixarNormaDoSenado(urn: string): Promise<ResultadoDownloadSenado> {
  const metadados = await consultarMetadadosNormaSenado(urn);

  const resTexto = await fetch(
    `/api/senado/texto/${encodeURIComponent(metadados.binarioId)}`,
    {
      headers: { Accept: 'application/json' },
    }
  );
  if (!resTexto.ok) {
    throw new Error(
      await lerErroResposta(resTexto, 'Falha ao baixar o texto oficial do Senado Federal.')
    );
  }

  const payload = (await resTexto.json()) as {
    binarioId: string;
    html: string;
    hashConteudo: string;
    lastSaved: string | null;
  };

  const textoLimpo = converterHtmlSenadoParaTextoLegal(payload.html);
  if (!textoLimpo) {
    throw new Error('O documento obtido no Senado Federal não contém texto legível.');
  }

  return {
    metadados,
    textoLimpo,
    hashConteudo: payload.hashConteudo,
    lastSaved: payload.lastSaved,
  };
}

export async function buscarNormasNoSenado(
  query: string,
  pagina = 0
): Promise<{ total: number; itens: ResultadoBuscaSenadoItem[] }> {
  const res = await fetch(
    `/api/senado/buscar?q=${encodeURIComponent(query)}&pagina=${encodeURIComponent(String(pagina))}`,
    {
      headers: { Accept: 'application/json' },
    }
  );
  if (!res.ok) {
    throw new Error(
      await lerErroResposta(res, 'Falha ao pesquisar no catálogo do Senado Federal.')
    );
  }
  return (await res.json()) as { total: number; itens: ResultadoBuscaSenadoItem[] };
}
