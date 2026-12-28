import { describe, expect, it } from 'vitest';
import { tamanoMonto } from '../src/logica';
import { inicialDe, tonoDe } from '../src/vistas/fila';

describe('inicial del círculo de cada movimiento', () => {
  it('toma la primera letra o número, en mayúscula y sin tilde', () => {
    expect(inicialDe('Supermercado Día')).toBe('S');
    expect(inicialDe('  éxito')).toBe('E');
    expect(inicialDe('Ñandú')).toBe('N');
    expect(inicialDe('24hs kiosco')).toBe('2');
  });

  it('se saltea símbolos y emojis al principio, y si no hay nada usa un punto', () => {
    expect(inicialDe('«Café»')).toBe('C');
    expect(inicialDe('🍕 Pizza')).toBe('P');
    expect(inicialDe('***')).toBe('·');
    expect(inicialDe('')).toBe('·');
  });
});

describe('color de cada categoría', () => {
  it('es siempre el mismo para la misma categoría y está entre 0 y 7', () => {
    for (const c of ['', 'ocio', 'supermercado', 'categoría-nueva-123']) {
      expect(tonoDe(c)).toBe(tonoDe(c));
      expect(tonoDe(c)).toBeGreaterThanOrEqual(0);
      expect(tonoDe(c)).toBeLessThanOrEqual(7);
    }
  });

  it('las categorías iniciales no quedan todas en el mismo color', () => {
    const tonos = new Set(['supermercado', 'comidas', 'transporte', 'servicios', 'suscripciones', 'salud', 'ocio', 'ropa', 'hogar', 'educacion', 'otros'].map(tonoDe));
    expect(tonos.size).toBeGreaterThanOrEqual(5);
  });
});

describe('tamaño del número grande del Resumen', () => {
  it('achica el número cuanto más largo es', () => {
    expect(tamanoMonto('$ 446.178')).toBe('normal');
    expect(tamanoMonto('-$ 1.234.567')).toBe('largo');
    expect(tamanoMonto('-$ 123.456.789,50')).toBe('muy-largo');
  });
});
