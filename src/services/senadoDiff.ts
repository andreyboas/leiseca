import type { AlteracaoNormaSenadoApi } from '@/src/services/senadoClient';
import type {
  Artigo,
  RegistroAlteracaoSenado,
  ResumoUltimaAtualizacaoSenado,
  TipoEventoLegislativo,
} from '@/src/types/domain';

const MESES_PT: Record<string, string> = {
  janeiro: '01',
  fevereiro: '02',
  marco: '03',
  março: '03',
  abril: '04',
  maio: '05',
  junho: '06',
  julho: '07',
  agosto: '08',
  setembro: '09',
  outubro: '10',
  novembro: '11',
  dezembro: '12',
};

export function formatarDataBRCurtaDeTs(ts: number): string {
  const d = new Date(ts);
  const dia = String(d.getDate()).padStart(2, '0');
  const mes = String(d.getMonth() + 1).padStart(2, '0');
  const ano = d.getFullYear();
  return `${dia}/${mes}/${ano}`;
}

export function normalizarNumeroArtigoParaComparacao(raw: string): string {
  if (!raw) return '';
  let s = raw
    .trim()
    .replace(/^art\.?\s*/i, '')
    .split(',')[0]
    .trim();
  // Remove ordinais º ° o ao final do numeral base (mantendo sufixos como -A, -B)
  s = s.replace(/^(\d+(?:\.\d+)*)\s*[º°o](?=$|-)/i, '$1');
  // Remove separadores de milhar (1.015 -> 1015)
  s = s.replace(/\./g, '');
  return s.replace(/\s+/g, '').toUpperCase();
}

export function extrairNumeroArtigoDeDispositivo(dispositivo: string): string {
  if (!dispositivo) return '';
  const m = dispositivo.match(/Art\.?\s*(\d+(?:\.\d+)*(?:[º°o])?(?:\s*-\s*[A-Za-z]+)?)/i);
  if (m) {
    return m[1].replace(/\s+/g, '');
  }
  return dispositivo.split(',')[0]?.trim().slice(0, 40) || '';
}

export function extrairDataDeTextoLegislativo(texto: string): string | undefined {
  if (!texto) return undefined;

  // DD/MM/AAAA ou D/M/AAAA
  const mBarra = texto.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/);
  if (mBarra) {
    return `${mBarra[1].padStart(2, '0')}/${mBarra[2].padStart(2, '0')}/${mBarra[3]}`;
  }

  // DD.MM.AAAA
  const mPonto = texto.match(/\b(\d{1,2})\.(\d{1,2})\.(\d{4})\b/);
  if (mPonto) {
    return `${mPonto[1].padStart(2, '0')}/${mPonto[2].padStart(2, '0')}/${mPonto[3]}`;
  }

  // DD de mês de AAAA
  const mExtenso = texto.match(
    /\b(\d{1,2})(?:º|°)?\s+de\s+([a-zçãõáéíóú]+)\s+de\s+(\d{4})\b/i
  );
  if (mExtenso) {
    const mes = MESES_PT[mExtenso[2].toLowerCase()];
    if (mes) {
      return `${mExtenso[1].padStart(2, '0')}/${mes}/${mExtenso[3]}`;
    }
  }

  // Apenas ano ("de 2024", "/2024")
  const mAno = texto.match(/(?:,\s*de\s+|\/)(\d{4})\b/);
  if (mAno) {
    return mAno[1];
  }

  return undefined;
}

function extrairNormaDeRemissao(notaInterna: string): string | undefined {
  const m = notaInterna.match(
    /(?:pel[oa]|da|do)\s+(.+?)(?:,\s*de\s+\d|\s+de\s+\d{2}\/\d{2}\/\d{4}|$)/i
  );
  if (m && m[1]) {
    const normaLimpa = m[1].replace(/[.;,\s]+$/, '').trim();
    if (normaLimpa.length >= 3) return normaLimpa.slice(0, 140);
  }
  const mDireta = notaInterna.match(
    /((?:Emenda\s+Constitucional|EC|PEC|Lei\s+Complementar|Lei\s+Ordin[áa]ria|Lei|Decreto-Lei|Medida\s+Provis[óo]ria|MP|ADPF|ADI)\s+n?[º°o]?\s*[\d.\-\/]+)/i
  );
  return mDireta?.[1]?.trim();
}

const REGEX_NOTA_LEGISLATIVA =
  /\(([^()]{0,240}?(?:Inclu[íi]d[oa]|Acresc[ie]d[oa]|Inserid[oa]|Promulgad[oa]|Revogad[oa]|Suprimid[oa]|Vetad[oa]|Reda[çc][ãa]o\s+dada|Alterad[oa])[^()]{0,200})\)/gi;

function classificarNotaInline(conteudo: string): TipoEventoLegislativo | null {
  const lower = conteudo.toLowerCase();
  if (
    /revogad[oa]|suprimid[oa]|vetad[oa]/i.test(lower)
  ) {
    return 'revogado';
  }
  if (/inclu[íi]d[oa]|acresc[ie]d[oa]|inserid[oa]|promulgad[oa]/i.test(lower)) {
    return 'adicionado';
  }
  if (/reda[çc][ãa]o\s+dada|alterad[oa]/i.test(lower)) {
    return 'alterado';
  }
  return null;
}

export function extrairEventosLegislativosDoArtigo(
  artigo: Pick<Artigo, 'numero' | 'blocos'>,
  detectadoEm = Date.now()
): RegistroAlteracaoSenado[] {
  const eventos: RegistroAlteracaoSenado[] = [];
  const chavesVistas = new Set<string>();

  for (const bloco of artigo.blocos) {
    for (const m of bloco.texto.matchAll(REGEX_NOTA_LEGISLATIVA)) {
      const conteudo = m[1].replace(/\s+/g, ' ').trim();
      const tipo = classificarNotaInline(conteudo);
      if (!tipo) continue;

      const normaAlteradora = extrairNormaDeRemissao(conteudo);
      const dataEvento = extrairDataDeTextoLegislativo(conteudo);
      const dispBase =
        bloco.tipo === 'caput'
          ? `Art. ${artigo.numero}`
          : `Art. ${artigo.numero}, ${bloco.rotulo}`;
      const chave = `${tipo}|${normalizarNumeroArtigoParaComparacao(artigo.numero)}|${normaAlteradora || conteudo}|${dataEvento || ''}`;
      if (chavesVistas.has(chave)) continue;
      chavesVistas.add(chave);

      eventos.push({
        id: `rem_${normalizarNumeroArtigoParaComparacao(artigo.numero)}_${eventos.length}_${tipo}`,
        tipo,
        artigoNumero: artigo.numero,
        dispositivo: dispBase,
        normaAlteradora,
        dataEvento,
        operacaoOriginal: conteudo,
        resumo: conteudo.slice(0, 220),
        origem: 'texto_remissao',
        detectadoEm,
      });
    }
  }

  return eventos;
}

export function parseDataParaTimestampOrdenacao(dataStr?: string): number {
  if (!dataStr) return 0;
  const mFull = dataStr.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (mFull) {
    return Date.UTC(Number(mFull[3]), Number(mFull[2]) - 1, Number(mFull[1]));
  }
  const mAno = dataStr.match(/^(\d{4})$/);
  if (mAno) {
    return Date.UTC(Number(mAno[1]), 0, 1);
  }
  return 0;
}

export function converterVidesParaRegistros(
  alteracoesApi: AlteracaoNormaSenadoApi[] = [],
  detectadoEm = Date.now()
): RegistroAlteracaoSenado[] {
  const lista: RegistroAlteracaoSenado[] = [];
  const vistos = new Set<string>();

  for (let i = 0; i < alteracoesApi.length; i++) {
    const item = alteracoesApi[i];
    const artigoNumero = extrairNumeroArtigoDeDispositivo(item.dispositivo);
    const chave = `${item.tipo}|${item.dispositivo.toLowerCase()}|${item.norma.toLowerCase()}|${item.dataAssinatura}`;
    if (vistos.has(chave)) continue;
    vistos.add(chave);

    lista.push({
      id: `vides_${i}_${item.tipo}_${normalizarNumeroArtigoParaComparacao(artigoNumero || item.dispositivo)}`,
      tipo: item.tipo,
      artigoNumero,
      dispositivo: item.dispositivo,
      normaAlteradora: item.norma,
      dataEvento: item.dataAssinatura || item.dataPublicacao || undefined,
      dataPublicacao: item.dataPublicacao || undefined,
      operacaoOriginal: item.operacao,
      nota: item.nota,
      resumo: `${item.operacao} em ${item.dispositivo}`,
      origem: 'senado_vides',
      detectadoEm,
    });
  }

  return lista;
}

function normalizarTextoComparacao(texto: string): string {
  return texto.replace(/\s+/g, ' ').trim();
}

function truncarTrecho(texto: string, max = 160): string {
  const limpo = normalizarTextoComparacao(texto);
  if (limpo.length <= max) return limpo;
  return `${limpo.slice(0, max - 1)}…`;
}

function textoIndicaRevogacao(texto: string): boolean {
  return /\(\s*(?:Revogad[oa]|Suprimid[oa]|Vetad[oa])\b/i.test(texto);
}

function construirMapaArtigos(artigos: Artigo[]): Map<string, Artigo[]> {
  const mapa = new Map<string, Artigo[]>();
  for (const art of artigos) {
    const chave = normalizarNumeroArtigoParaComparacao(art.numero) || `ORD_${art.ordem}`;
    const arr = mapa.get(chave) || [];
    arr.push(art);
    mapa.set(chave, arr);
  }
  return mapa;
}

function encontrarMetadadoVidesParaArtigo(
  artigoNumeroNorm: string,
  tipo: TipoEventoLegislativo,
  videsRegistros: RegistroAlteracaoSenado[]
): RegistroAlteracaoSenado | undefined {
  if (!artigoNumeroNorm) return undefined;
  return (
    videsRegistros.find(
      (v) =>
        v.tipo === tipo &&
        normalizarNumeroArtigoParaComparacao(v.artigoNumero) === artigoNumeroNorm
    ) ||
    videsRegistros.find(
      (v) => normalizarNumeroArtigoParaComparacao(v.artigoNumero) === artigoNumeroNorm
    )
  );
}

export function computarDiffArtigosSenado(params: {
  artigosAntigos: Artigo[];
  artigosNovos: Artigo[];
  alteracoesApi?: AlteracaoNormaSenadoApi[];
  historicoAnterior?: RegistroAlteracaoSenado[];
  detectadoEm?: number;
}): {
  historico: RegistroAlteracaoSenado[];
  diffDetectado: RegistroAlteracaoSenado[];
  resumoUltimaAtualizacao?: ResumoUltimaAtualizacaoSenado;
} {
  const detectadoEm = params.detectadoEm ?? Date.now();
  const dataHojeBR = formatarDataBRCurtaDeTs(detectadoEm);
  const videsRegistros = converterVidesParaRegistros(
    params.alteracoesApi || [],
    detectadoEm
  );

  const mapaAntigos = construirMapaArtigos(params.artigosAntigos);
  const mapaNovos = construirMapaArtigos(params.artigosNovos);
  const diffDetectado: RegistroAlteracaoSenado[] = [];

  // 1. Artigos novos e artigos alterados / com novos blocos ou revogações internas
  for (const [chaveNum, listaNovos] of mapaNovos.entries()) {
    const listaAntigos = mapaAntigos.get(chaveNum) || [];

    for (let idx = 0; idx < listaNovos.length; idx++) {
      const novoArt = listaNovos[idx];
      const antArt = listaAntigos[idx];

      if (!antArt) {
        const ehRevogadoDesdeOrigem = textoIndicaRevogacao(novoArt.textoIntegral);
        const tipoEvento: TipoEventoLegislativo = ehRevogadoDesdeOrigem
          ? 'revogado'
          : 'adicionado';
        const remissoes = extrairEventosLegislativosDoArtigo(novoArt, detectadoEm);
        const metaVides = encontrarMetadadoVidesParaArtigo(
          chaveNum,
          tipoEvento,
          videsRegistros
        );
        const metaRem = remissoes.find((r) => r.tipo === tipoEvento) || remissoes[0];

        diffDetectado.push({
          id: `diff_${detectadoEm}_add_${chaveNum}_${idx}`,
          tipo: tipoEvento,
          artigoNumero: novoArt.numero,
          dispositivo: `Art. ${novoArt.numero}`,
          normaAlteradora: metaVides?.normaAlteradora || metaRem?.normaAlteradora,
          dataEvento: metaVides?.dataEvento || metaRem?.dataEvento || dataHojeBR,
          dataPublicacao: metaVides?.dataPublicacao,
          operacaoOriginal:
            tipoEvento === 'revogado'
              ? 'Dispositivo revogado detectado na atualização'
              : 'Novo artigo adicionado',
          resumo:
            tipoEvento === 'revogado'
              ? `Art. ${novoArt.numero} consta como revogado na compilação oficial.`
              : `Novo Art. ${novoArt.numero} incorporado à norma.`,
          trechoDepois: truncarTrecho(novoArt.textoIntegral),
          origem: 'diff_versao',
          detectadoEm,
          novoNaUltimaAtualizacao: true,
        });
        continue;
      }

      // Artigo já existia — verifica blocos adicionados, revogados ou texto modificado
      const textoAntNorm = normalizarTextoComparacao(antArt.textoIntegral);
      const textoNovoNorm = normalizarTextoComparacao(novoArt.textoIntegral);
      if (textoAntNorm === textoNovoNorm) continue;

      const rotulosAntigos = new Set(
        antArt.blocos.map((b) => `${b.tipo}:${b.rotulo.toLowerCase()}`)
      );
      const rotulosNovos = new Set(
        novoArt.blocos.map((b) => `${b.tipo}:${b.rotulo.toLowerCase()}`)
      );

      let registrouSubEvento = false;

      // Blocos adicionados (§, incisos, alíneas)
      for (const blocoNovo of novoArt.blocos) {
        const chaveBloco = `${blocoNovo.tipo}:${blocoNovo.rotulo.toLowerCase()}`;
        if (!rotulosAntigos.has(chaveBloco)) {
          const rev = textoIndicaRevogacao(blocoNovo.texto);
          const tipoSub: TipoEventoLegislativo = rev ? 'revogado' : 'adicionado';
          const metaVides = encontrarMetadadoVidesParaArtigo(
            chaveNum,
            tipoSub,
            videsRegistros
          );
          const eventosBloco = extrairEventosLegislativosDoArtigo(
            { numero: novoArt.numero, blocos: [blocoNovo] },
            detectadoEm
          );
          const metaRem = eventosBloco[0];

          diffDetectado.push({
            id: `diff_${detectadoEm}_blk_${chaveNum}_${blocoNovo.id}`,
            tipo: tipoSub,
            artigoNumero: novoArt.numero,
            dispositivo: `Art. ${novoArt.numero}, ${blocoNovo.rotulo}`,
            normaAlteradora: metaVides?.normaAlteradora || metaRem?.normaAlteradora,
            dataEvento: metaVides?.dataEvento || metaRem?.dataEvento || dataHojeBR,
            dataPublicacao: metaVides?.dataPublicacao,
            operacaoOriginal: rev
              ? 'Dispositivo revogado'
              : 'Novo parágrafo/inciso/alínea adicionado',
            resumo: rev
              ? `${blocoNovo.rotulo} marcado como revogado no Art. ${novoArt.numero}.`
              : `${blocoNovo.rotulo} adicionado ao Art. ${novoArt.numero}.`,
            trechoDepois: truncarTrecho(blocoNovo.texto),
            origem: 'diff_versao',
            detectadoEm,
            novoNaUltimaAtualizacao: true,
          });
          registrouSubEvento = true;
        }
      }

      // Blocos removidos ou recém-marcados como revogados
      for (const blocoAnt of antArt.blocos) {
        const chaveBloco = `${blocoAnt.tipo}:${blocoAnt.rotulo.toLowerCase()}`;
        const blocoCorrespNovo = novoArt.blocos.find(
          (b) => `${b.tipo}:${b.rotulo.toLowerCase()}` === chaveBloco
        );
        const foiRemovido = !rotulosNovos.has(chaveBloco);
        const recemMarcadoRevogado =
          !!blocoCorrespNovo &&
          !textoIndicaRevogacao(blocoAnt.texto) &&
          textoIndicaRevogacao(blocoCorrespNovo.texto);

        if (foiRemovido || recemMarcadoRevogado) {
          const metaVides = encontrarMetadadoVidesParaArtigo(
            chaveNum,
            'revogado',
            videsRegistros
          );
          const eventosBloco = blocoCorrespNovo
            ? extrairEventosLegislativosDoArtigo(
                { numero: novoArt.numero, blocos: [blocoCorrespNovo] },
                detectadoEm
              )
            : [];
          const metaRem = eventosBloco.find((e) => e.tipo === 'revogado') || eventosBloco[0];

          diffDetectado.push({
            id: `diff_${detectadoEm}_rev_${chaveNum}_${blocoAnt.id}`,
            tipo: 'revogado',
            artigoNumero: novoArt.numero,
            dispositivo:
              blocoAnt.tipo === 'caput'
                ? `Art. ${novoArt.numero}`
                : `Art. ${novoArt.numero}, ${blocoAnt.rotulo}`,
            normaAlteradora: metaVides?.normaAlteradora || metaRem?.normaAlteradora,
            dataEvento: metaVides?.dataEvento || metaRem?.dataEvento || dataHojeBR,
            dataPublicacao: metaVides?.dataPublicacao,
            operacaoOriginal: 'Dispositivo revogado',
            resumo: `${blocoAnt.tipo === 'caput' ? `Art. ${novoArt.numero}` : blocoAnt.rotulo} revogado ou suprimido.`,
            trechoAntes: truncarTrecho(blocoAnt.texto),
            trechoDepois: blocoCorrespNovo ? truncarTrecho(blocoCorrespNovo.texto) : undefined,
            origem: 'diff_versao',
            detectadoEm,
            novoNaUltimaAtualizacao: true,
          });
          registrouSubEvento = true;
        }
      }

      // Alteração redacional do caput ou blocos existentes
      if (!registrouSubEvento) {
        const passouASerRevogado =
          !textoIndicaRevogacao(antArt.textoIntegral) &&
          textoIndicaRevogacao(novoArt.textoIntegral);
        const tipoAlteracao: TipoEventoLegislativo = passouASerRevogado
          ? 'revogado'
          : 'alterado';
        const metaVides = encontrarMetadadoVidesParaArtigo(
          chaveNum,
          tipoAlteracao,
          videsRegistros
        );
        const remissoes = extrairEventosLegislativosDoArtigo(novoArt, detectadoEm);
        const metaRem = remissoes[0];

        diffDetectado.push({
          id: `diff_${detectadoEm}_alt_${chaveNum}_${idx}`,
          tipo: tipoAlteracao,
          artigoNumero: novoArt.numero,
          dispositivo: `Art. ${novoArt.numero}`,
          normaAlteradora: metaVides?.normaAlteradora || metaRem?.normaAlteradora,
          dataEvento: metaVides?.dataEvento || metaRem?.dataEvento || dataHojeBR,
          dataPublicacao: metaVides?.dataPublicacao,
          operacaoOriginal:
            tipoAlteracao === 'revogado' ? 'Revogação' : 'Alteração de redação',
          resumo:
            tipoAlteracao === 'revogado'
              ? `Art. ${novoArt.numero} passou a constar como revogado.`
              : `Texto do Art. ${novoArt.numero} atualizado.`,
          trechoAntes: truncarTrecho(antArt.textoIntegral),
          trechoDepois: truncarTrecho(novoArt.textoIntegral),
          origem: 'diff_versao',
          detectadoEm,
          novoNaUltimaAtualizacao: true,
        });
      }
    }
  }

  // 2. Artigos que existiam na versão anterior e foram removidos na nova versão
  for (const [chaveNum, listaAntigos] of mapaAntigos.entries()) {
    const listaNovos = mapaNovos.get(chaveNum) || [];
    if (listaAntigos.length > listaNovos.length) {
      for (let idx = listaNovos.length; idx < listaAntigos.length; idx++) {
        const antArt = listaAntigos[idx];
        const metaVides = encontrarMetadadoVidesParaArtigo(
          chaveNum,
          'revogado',
          videsRegistros
        );
        diffDetectado.push({
          id: `diff_${detectadoEm}_del_${chaveNum}_${idx}`,
          tipo: 'revogado',
          artigoNumero: antArt.numero,
          dispositivo: `Art. ${antArt.numero}`,
          normaAlteradora: metaVides?.normaAlteradora,
          dataEvento: metaVides?.dataEvento || dataHojeBR,
          dataPublicacao: metaVides?.dataPublicacao,
          operacaoOriginal: 'Artigo revogado ou suprimido',
          resumo: `Art. ${antArt.numero} removido da compilação vigente.`,
          trechoAntes: truncarTrecho(antArt.textoIntegral),
          origem: 'diff_versao',
          detectadoEm,
          novoNaUltimaAtualizacao: true,
        });
      }
    }
  }

  // 3. Detecta novas normas/emendas no vides que ainda não estavam no histórico anterior
  const chavesVidesAnteriores = new Set(
    (params.historicoAnterior || [])
      .filter((h) => h.origem === 'senado_vides')
      .map(
        (h) =>
          `${h.tipo}|${h.dispositivo.toLowerCase()}|${(h.normaAlteradora || '').toLowerCase()}|${h.dataEvento || ''}`
      )
  );

  const videsComMarcacao = videsRegistros.map((v) => {
    const chave = `${v.tipo}|${v.dispositivo.toLowerCase()}|${(v.normaAlteradora || '').toLowerCase()}|${v.dataEvento || ''}`;
    const ehNovoVide =
      params.historicoAnterior &&
      params.historicoAnterior.length > 0 &&
      !chavesVidesAnteriores.has(chave);
    return ehNovoVide ? { ...v, novoNaUltimaAtualizacao: true } : v;
  });

  // Limpa flag "novoNaUltimaAtualizacao" dos registros antigos apenas se houve novos eventos nesta atualização
  const houveNovidades =
    diffDetectado.length > 0 || videsComMarcacao.some((v) => v.novoNaUltimaAtualizacao);

  const anterioresLimpas = (params.historicoAnterior || []).map((h) =>
    houveNovidades && h.novoNaUltimaAtualizacao
      ? { ...h, novoNaUltimaAtualizacao: false }
      : h
  );

  // Combina: diffDetectado + videsComMarcacao + anteriores (deduplicados, diffDetectado tem prioridade)
  const combinado: RegistroAlteracaoSenado[] = [];
  const chavesGlobais = new Set<string>();

  const adicionarSeUnico = (reg: RegistroAlteracaoSenado) => {
    const chave =
      reg.origem === 'diff_versao'
        ? `diff|${reg.detectadoEm}|${reg.tipo}|${reg.dispositivo.toLowerCase()}`
        : `${reg.origem}|${reg.tipo}|${reg.dispositivo.toLowerCase()}|${(reg.normaAlteradora || '').toLowerCase()}|${reg.dataEvento || ''}`;
    if (chavesGlobais.has(chave)) return;
    chavesGlobais.add(chave);
    combinado.push(reg);
  };

  for (const d of diffDetectado) adicionarSeUnico(d);
  for (const v of videsComMarcacao) adicionarSeUnico(v);
  for (const a of anterioresLimpas) adicionarSeUnico(a);

  // Ordena: primeiro novidades da atualização, depois data do evento mais recente
  combinado.sort((a, b) => {
    if (!!a.novoNaUltimaAtualizacao !== !!b.novoNaUltimaAtualizacao) {
      return a.novoNaUltimaAtualizacao ? -1 : 1;
    }
    const ta = parseDataParaTimestampOrdenacao(a.dataEvento);
    const tb = parseDataParaTimestampOrdenacao(b.dataEvento);
    if (ta !== tb) return tb - ta;
    return b.detectadoEm - a.detectadoEm;
  });

  const novosItens = combinado.filter((r) => r.novoNaUltimaAtualizacao);
  const resumoUltimaAtualizacao: ResumoUltimaAtualizacaoSenado | undefined = houveNovidades
    ? {
        detectadoEm,
        adicionados: novosItens.filter((i) => i.tipo === 'adicionado').length,
        revogados: novosItens.filter((i) => i.tipo === 'revogado').length,
        alterados: novosItens.filter((i) => i.tipo === 'alterado').length,
      }
    : undefined;

  return {
    historico: combinado.slice(0, 650),
    diffDetectado,
    resumoUltimaAtualizacao,
  };
}

export function construirHistoricoInicialSenado(params: {
  artigos: Artigo[];
  alteracoesApi?: AlteracaoNormaSenadoApi[];
  detectadoEm?: number;
}): RegistroAlteracaoSenado[] {
  const detectadoEm = params.detectadoEm ?? Date.now();
  const vides = converterVidesParaRegistros(params.alteracoesApi || [], detectadoEm);
  const saida: RegistroAlteracaoSenado[] = [];
  const chaves = new Set<string>();

  const pushUnico = (reg: RegistroAlteracaoSenado) => {
    const ch = `${reg.tipo}|${normalizarNumeroArtigoParaComparacao(reg.artigoNumero)}|${(reg.normaAlteradora || '').toLowerCase()}|${reg.dataEvento || ''}`;
    if (chaves.has(ch)) return;
    chaves.add(ch);
    saida.push(reg);
  };

  for (const v of vides) pushUnico(v);
  for (const art of params.artigos) {
    for (const ev of extrairEventosLegislativosDoArtigo(art, detectadoEm)) {
      pushUnico(ev);
    }
  }

  saida.sort((a, b) => {
    const ta = parseDataParaTimestampOrdenacao(a.dataEvento);
    const tb = parseDataParaTimestampOrdenacao(b.dataEvento);
    if (ta !== tb) return tb - ta;
    return b.detectadoEm - a.detectadoEm;
  });

  return saida.slice(0, 650);
}
