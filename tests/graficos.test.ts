import { describe, expect, it } from 'vitest';
import { deslizamiento, escalaEje, etiquetaEje } from '../src/logica';

describe('eje vertical del gráfico', () => {
  it('sin gastos no hay marcas', () => {
    expect(escalaEje(0)).toEqual({ tope: 0, marcas: [] });
    expect(escalaEje(-5)).toEqual({ tope: 0, marcas: [] });
  });

  it('redondea el tope hacia arriba con marcas parejas', () => {
    expect(escalaEje(1411)).toEqual({ tope: 1500, marcas: [500, 1000, 1500] });
    expect(escalaEje(450_000)).toEqual({ tope: 600_000, marcas: [200_000, 400_000, 600_000] });
  });

  it('el tope siempre alcanza al máximo y las marcas crecen parejo', () => {
    for (const maximo of [1, 7, 99, 100, 101, 999, 1234, 3822, 19_999, 450_000, 1_234_567, 98_000_000]) {
      const { tope, marcas } = escalaEje(maximo);
      expect(tope).toBeGreaterThanOrEqual(maximo);
      expect(marcas.length).toBeGreaterThanOrEqual(1);
      expect(marcas.length).toBeLessThanOrEqual(4);
      expect(marcas[marcas.length - 1]).toBe(tope);
      const paso = marcas[0];
      marcas.forEach((m, i) => expect(m).toBeCloseTo(paso * (i + 1), 6));
      expect(tope - maximo).toBeLessThan(paso);
    }
  });

  it('funciona con montos chicos y decimales', () => {
    const { tope, marcas } = escalaEje(0.5);
    expect(tope).toBeGreaterThanOrEqual(0.5);
    expect(marcas.every((m) => Number.isFinite(m))).toBe(true);
  });
});

describe('etiquetas del eje', () => {
  it('abrevia miles y millones con coma decimal', () => {
    expect(etiquetaEje(500)).toBe('500');
    expect(etiquetaEje(1000)).toBe('1 mil');
    expect(etiquetaEje(1500)).toBe('1,5 mil');
    expect(etiquetaEje(450_000)).toBe('450 mil');
    expect(etiquetaEje(2_500_000)).toBe('2,5 M');
  });
});

describe('deslizar sobre el gráfico', () => {
  it('hacia la derecha va al período anterior y hacia la izquierda al siguiente', () => {
    expect(deslizamiento(120, 5, 200)).toBe(-1);
    expect(deslizamiento(-120, -5, 200)).toBe(1);
  });

  it('ignora toques, movimientos cortos, verticales y lentos', () => {
    expect(deslizamiento(0, 0, 50)).toBe(0);
    expect(deslizamiento(30, 0, 100)).toBe(0);
    expect(deslizamiento(80, 90, 200)).toBe(0);
    expect(deslizamiento(80, 60, 200)).toBe(0);
    expect(deslizamiento(200, 0, 1500)).toBe(0);
  });

  it('acepta un movimiento algo inclinado', () => {
    expect(deslizamiento(90, 40, 300)).toBe(-1);
  });
});
