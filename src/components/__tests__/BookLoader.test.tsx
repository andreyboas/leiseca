import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { BookLoader, CarregandoPagina, TelaCarregando } from '../BookLoader';

describe('BookLoader', () => {
  it('renderiza os três livros e anuncia o carregamento para leitores de tela', () => {
    const html = renderToStaticMarkup(<BookLoader />);
    expect(html).toContain('role="status"');
    expect(html).toContain('Carregando…');
    expect(html.match(/class="lsl-livro lsl-[123]"/g)).toHaveLength(3);
    expect(html).toContain('prefers-reduced-motion');
  });

  it('mostra o texto quando pedido e o fundo azul quando comFundo', () => {
    const comTexto = renderToStaticMarkup(<BookLoader mostrarTexto texto="Processando arquivo…" />);
    expect(comTexto).toContain('Processando arquivo…');
    expect(comTexto).not.toContain('sr-only');
    expect(renderToStaticMarkup(<BookLoader comFundo />)).toContain('fill="#0F1B2D"');
    expect(renderToStaticMarkup(<BookLoader />)).not.toContain('fill="#0F1B2D"');
  });

  it('TelaCarregando ocupa a tela com o texto', () => {
    expect(renderToStaticMarkup(<TelaCarregando texto="Abrindo…" />)).toContain('Abrindo…');
  });

  it('CarregandoPagina centraliza vertical e horizontalmente na área da página', () => {
    const html = renderToStaticMarkup(<CarregandoPagina texto="Carregando painel…" />);
    expect(html).toContain('h-full');
    expect(html).toContain('items-center');
    expect(html).toContain('justify-center');
    expect(html).toContain('Carregando painel…');
  });

  it('CarregandoPagina não reinicia animação secundária enquanto o splash inicial está ativo', async () => {
    const { InitialLoadProvider } = await import('@/src/contexts/InitialLoadContext');
    const duranteSplash = renderToStaticMarkup(
      <InitialLoadProvider splashAtivo={true} notificarConteudoPronto={() => {}}>
        <CarregandoPagina texto="Carregando painel…" />
      </InitialLoadProvider>
    );
    expect(duranteSplash).toBe('');

    const aposSplash = renderToStaticMarkup(
      <InitialLoadProvider splashAtivo={false} notificarConteudoPronto={() => {}}>
        <CarregandoPagina texto="Carregando painel…" />
      </InitialLoadProvider>
    );
    expect(aposSplash).toContain('Carregando painel…');
  });
});
