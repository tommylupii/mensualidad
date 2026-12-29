import { describe, expect, it } from 'vitest';
import { barrasDiarias, desdeActual, desdeConteo, reinicioMensual } from '../src/logica';

const ahora = new Date(2027, 0, 20, 15, 0, 0);

describe('inicio del conteo del Resumen', () => {
  it('sin valor o con basura no hay punto de partida', () => {
    expect(desdeConteo('', ahora)).toBeNull();
    expect(desdeConteo('hola', ahora)).toBeNull();
  });

  it('un punto de este mes vale, incluso el primer instante y el mismo momento', () => {
    expect(desdeConteo(new Date(2027, 0, 1, 0, 0, 0).toISOString(), ahora)?.getTime()).toBe(new Date(2027, 0, 1).getTime());
    expect(desdeConteo(new Date(2027, 0, 10, 9, 30).toISOString(), ahora)).not.toBeNull();
    expect(desdeConteo(ahora.toISOString(), ahora)).not.toBeNull();
  });

  it('un punto de un mes anterior ya no cuenta: el mes nuevo arranca de cero', () => {
    expect(desdeConteo(new Date(2026, 11, 31, 23, 59).toISOString(), ahora)).toBeNull();
  });

  it('un punto en el futuro se ignora', () => {
    expect(desdeConteo(new Date(2027, 0, 25).toISOString(), ahora)).toBeNull();
  });

  it('sin reinicio mensual el punto de un mes anterior sigue valiendo', () => {
    const viejo = new Date(2026, 10, 5, 9, 0).toISOString();
    expect(desdeConteo(viejo, ahora, false)?.getTime()).toBe(Date.parse(viejo));
    expect(desdeConteo(viejo, ahora, true)).toBeNull();
  });

  it('sin reinicio mensual un punto en el futuro o basura se ignora igual', () => {
    expect(desdeConteo(new Date(2027, 0, 25).toISOString(), ahora, false)).toBeNull();
    expect(desdeConteo('hola', ahora, false)).toBeNull();
  });

  it('el reinicio mensual está prendido salvo que se guarde 0', () => {
    expect(reinicioMensual('')).toBe(true);
    expect(reinicioMensual('1')).toBe(true);
    expect(reinicioMensual('0')).toBe(false);
  });
});

describe('período actual', () => {
  const ahora = new Date(2027, 2, 15, 12, 0, 0);

  it('con reinicio mensual y sin conteo es el mes en curso', () => {
    const r = desdeActual('', '1', ahora);
    expect(r.tipo).toBe('mes');
    expect(r.desde).toEqual(new Date(2027, 2, 1));
  });

  it('con reinicio mensual y un conteo de este mes cuenta desde el conteo', () => {
    const pivote = new Date(2027, 2, 9, 8, 0, 0);
    const r = desdeActual(pivote.toISOString(), '1', ahora);
    expect(r.tipo).toBe('conteo');
    expect(r.desde).toEqual(pivote);
  });

  it('con reinicio mensual, un conteo de un mes anterior ya no vale', () => {
    const r = desdeActual(new Date(2027, 0, 9).toISOString(), '1', ahora);
    expect(r.tipo).toBe('mes');
  });

  it('sin reinicio mensual cuenta todo el historial o desde el conteo, aunque sea viejo', () => {
    expect(desdeActual('', '0', ahora)).toEqual({ desde: null, tipo: 'todo' });
    const viejo = new Date(2026, 5, 1);
    expect(desdeActual(viejo.toISOString(), '0', ahora)).toEqual({ desde: viejo, tipo: 'conteo' });
  });

  it('un conteo en el futuro no se tiene en cuenta', () => {
    expect(desdeActual(new Date(2027, 5, 1).toISOString(), '0', ahora).tipo).toBe('todo');
  });
});

describe('barras diarias', () => {
  const gasto = (dia: number, hora: number, centavos: number) => ({ t: new Date(2027, 2, dia, hora).getTime(), centavos, categoria: null });

  it('hay una barra por día, desde el día de inicio hasta antes del límite', () => {
    const b = barrasDiarias([gasto(2, 10, 1000), gasto(2, 20, 500), gasto(4, 9, 2000)], new Date(2027, 2, 2, 15), new Date(2027, 2, 6));
    expect(b).toHaveLength(4);
    expect(b.map((x) => x.total)).toEqual([15, 0, 20, 0]);
    expect(b[0].desde).toEqual(new Date(2027, 2, 2));
  });

  it('sin días no hay barras', () => {
    expect(barrasDiarias([], new Date(2027, 2, 6), new Date(2027, 2, 6))).toEqual([]);
  });
});
