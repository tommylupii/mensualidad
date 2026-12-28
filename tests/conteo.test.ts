import { describe, expect, it } from 'vitest';
import { desdeConteo, reinicioMensual } from '../src/logica';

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
