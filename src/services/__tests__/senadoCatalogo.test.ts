import { describe, expect, it } from 'vitest';
import {
  buscarItemCatalogoPorUrn,
  CATALOGO_SENADO_OFICIAL,
} from '../senadoCatalogo';

describe('senadoCatalogo', () => {
  it('contém Constituição Federal, ADCT e todos os códigos fundamentais com URNs válidas', () => {
    const siglas = new Set(CATALOGO_SENADO_OFICIAL.map((i) => i.sigla));
    for (const esperada of [
      'CF/88',
      'ADCT',
      'CC',
      'CPC',
      'CP',
      'CPP',
      'CLT',
      'CTN',
      'CDC',
      'CTB',
      'CE',
      'CPM',
      'CPPM',
      'CFlor',
      'CCom',
      'CBA',
      'CMin',
      'CAguas',
      'CBT',
      'LINDB',
    ]) {
      expect(siglas.has(esperada)).toBe(true);
    }

    const urnsUnicas = new Set<string>();
    const idsUnicos = new Set<string>();
    for (const item of CATALOGO_SENADO_OFICIAL) {
      expect(item.urn).toMatch(/^urn:lex:br:federal:[a-z0-9.:;_-]+$/i);
      expect(urnsUnicas.has(item.urn)).toBe(false);
      expect(idsUnicos.has(item.id)).toBe(false);
      urnsUnicas.add(item.urn);
      idsUnicos.add(item.id);
    }
  });

  it('localiza itens por URN de forma insensível a maiúsculas', () => {
    const cf = buscarItemCatalogoPorUrn('URN:LEX:BR:FEDERAL:CONSTITUICAO:1988-10-05;1988');
    expect(cf?.sigla).toBe('CF/88');
    expect(buscarItemCatalogoPorUrn('inexistente')).toBeUndefined();
  });
});
