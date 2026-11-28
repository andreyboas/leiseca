import { describe, expect, it } from 'vitest';
import { parseCodigoTexto } from '@/src/parser/legalParser';
import {
  converterHtmlSenadoParaTextoLegal,
  decodificarEntidadesHtml,
} from '../senadoHtmlParser';

describe('senadoHtmlParser', () => {
  it('decodifica entidades HTML portuguesas e numéricas preservando acentos', () => {
    const entrada = 'Constitui&ccedil;&atilde;o&#xa0;Art. 1&#186; &mdash; &ldquo;Ordem&rdquo;';
    expect(decodificarEntidadesHtml(entrada)).toBe(
      'Constituição Art. 1º — &ldquo;Ordem&rdquo;'
    );
  });

  it('converte HTML oficial do Senado removendo scripts, riscados, cabeçalho e assinaturas finais', () => {
    const htmlSimulado = `
      <html>
        <head><style>body { color: #000; }</style><script>alert(1)</script></head>
        <body>
          <p><span>CÂMARA DOS DEPUTADOS</span></p>
          <p><span>Centro de Documentação e Informação</span></p>
          <p><span>TÍTULO I</span></p>
          <p><span>DOS PRINCÍPIOS FUNDAMENTAIS</span></p>
          <p><span>Art. 1</span><span> º</span><span> A República Federativa do Brasil...</span></p>
          <p><span>Parágrafo único. Todo o poder emana do povo.</span><strike>Texto revogado</strike></p>
          <p><span>Brasília, 5 de outubro de 1988.</span></p>
          <p><span>Ulysses Guimarães - Presidente</span></p>
        </body>
      </html>
    `;

    const texto = converterHtmlSenadoParaTextoLegal(htmlSimulado);
    expect(texto).not.toContain('CÂMARA DOS DEPUTADOS');
    expect(texto).not.toContain('Centro de Documentação');
    expect(texto).not.toContain('alert(1)');
    expect(texto).not.toContain('Texto revogado');
    expect(texto).not.toContain('Ulysses Guimarães');
    expect(texto).toContain('Art. 1º A República Federativa do Brasil...');

    const artigos = parseCodigoTexto(texto, 'cf_teste');
    expect(artigos).toHaveLength(1);
    expect(artigos[0].numero).toBe('1º');
    expect(artigos[0].hierarquia.titulo).toBe('TÍTULO I — DOS PRINCÍPIOS FUNDAMENTAIS');
    expect(artigos[0].blocos).toHaveLength(2);
  });

  it('reconhece LIVRO PRIMEIRO e divisões por extenso (padrão do CTN) no parser', () => {
    const textoCtn = [
      'LIVRO PRIMEIRO',
      'SISTEMA TRIBUTÁRIO NACIONAL',
      'TÍTULO I',
      'DISPOSIÇÕES GERAIS',
      'Art. 2º O sistema tributário nacional é regido pelo disposto na Constituição.',
    ].join('\n');

    const artigos = parseCodigoTexto(textoCtn, 'ctn_teste');
    expect(artigos).toHaveLength(1);
    expect(artigos[0].hierarquia.livro).toBe('LIVRO PRIMEIRO — SISTEMA TRIBUTÁRIO NACIONAL');
    expect(artigos[0].hierarquia.titulo).toBe('TÍTULO I — DISPOSIÇÕES GERAIS');
  });
});
