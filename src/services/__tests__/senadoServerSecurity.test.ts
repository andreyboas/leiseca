import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { criarAppServidor } from '../../../server';

describe('segurança das rotas /api/senado', () => {
  let server: http.Server;
  let baseUrl = '';

  beforeAll(async () => {
    const app = criarAppServidor();
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        if (addr && typeof addr === 'object') {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  it('rejeita URNs inválidas ou tentativas de SSRF em /api/senado/norma', async () => {
    for (const invalida of [
      '',
      'https://evil.example/ssrf',
      'urn:lex:br:federal:lei:2002-01-10;10406/../../admin',
      'http://169.254.169.254/latest/meta-data/',
    ]) {
      const res = await fetch(
        `${baseUrl}/api/senado/norma?urn=${encodeURIComponent(invalida)}`
      );
      expect(res.status).toBe(400);
    }
  });

  it('rejeita binarioId malformado em /api/senado/texto/:binarioId', async () => {
    const res = await fetch(`${baseUrl}/api/senado/texto/abc$invalido`);
    expect(res.status).toBe(400);
  });

  it('rejeita buscas vazias ou curtas em /api/senado/buscar', async () => {
    const res = await fetch(`${baseUrl}/api/senado/buscar?q=a`);
    expect(res.status).toBe(400);
  });
});
