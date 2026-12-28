import { describe, expect, it } from 'vitest';
import { montoACentavos } from '../src/logica';
import { formatearMonto } from '../src/monto';

const f = (texto: string, cursor = texto.length) => formatearMonto(texto, cursor);

describe('monto con puntos de miles mientras se escribe', () => {
  it('agrupa de a tres cifras', () => {
    expect(f('1').texto).toBe('1');
    expect(f('1000').texto).toBe('1.000');
    expect(f('100000').texto).toBe('100.000');
    expect(f('1250000').texto).toBe('1.250.000');
  });

  it('acepta una coma con hasta dos decimales', () => {
    expect(f('1250,5').texto).toBe('1.250,5');
    expect(f('1250,567').texto).toBe('1.250,56');
    expect(f('1,2,3').texto).toBe('1,23');
    expect(f(',5').texto).toBe('0,5');
  });

  it('ignora letras y símbolos y no deja ceros de más', () => {
    expect(f('abc').texto).toBe('');
    expect(f('$ 1000').texto).toBe('1.000');
    expect(f('0005').texto).toBe('5');
    expect(f('0').texto).toBe('0');
  });

  it('vuelve a agrupar al borrar una cifra y al pegar números con puntos', () => {
    expect(f('1.00').texto).toBe('100');
    expect(f('1.0000').texto).toBe('10.000');
    expect(f('100.000,50').texto).toBe('100.000,50');
    expect(f('1.000.000').texto).toBe('1.000.000');
  });

  it('el cursor queda después de la misma cantidad de cifras', () => {
    expect(f('1000', 4)).toEqual({ texto: '1.000', cursor: 5 });
    expect(f('1000', 1)).toEqual({ texto: '1.000', cursor: 1 });
    expect(f('1000', 2)).toEqual({ texto: '1.000', cursor: 3 });
    expect(f('1.00', 1)).toEqual({ texto: '100', cursor: 1 });
    expect(f('', 0)).toEqual({ texto: '', cursor: 0 });
  });

  it('lo que queda escrito se interpreta como el monto pedido', () => {
    expect(montoACentavos(f('100000').texto)).toBe(10_000_000);
    expect(montoACentavos(f('1250,5').texto)).toBe(125_050);
    expect(montoACentavos(f('999').texto)).toBe(99_900);
    expect(montoACentavos(f('1000000').texto)).toBe(100_000_000);
  });
});
