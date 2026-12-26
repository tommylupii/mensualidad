import { describe, expect, it } from 'vitest';
import { plata } from '../src/dom';

const normal = (s: string) => s.replace(/\u00a0/g, ' ');

describe('plata', () => {
  it('omite los centavos cuando son cero', () => {
    expect(normal(plata(446178, 'ARS'))).toBe('$ 446.178');
    expect(normal(plata(0, 'ARS'))).toBe('$ 0');
    expect(normal(plata(-1137, 'ARS'))).toBe('-$ 1.137');
    expect(normal(plata(20000.0, 'USD'))).toContain('20.000');
    expect(normal(plata(20000.0, 'USD'))).not.toContain(',');
  });

  it('muestra siempre dos decimales cuando hay centavos', () => {
    expect(normal(plata(1137.5, 'ARS'))).toBe('$ 1.137,50');
    expect(normal(plata(0.07 + 0.01, 'ARS'))).toBe('$ 0,08');
    expect(normal(plata(10.1, 'ARS'))).toBe('$ 10,10');
  });

  it('trata como enteros los valores que dan cero centavos al redondear', () => {
    expect(normal(plata(1000.001, 'ARS'))).toBe('$ 1.000');
    expect(normal(plata(999.999, 'ARS'))).toBe('$ 1.000');
  });
});
