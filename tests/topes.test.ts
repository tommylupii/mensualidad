import { describe, expect, it } from 'vitest';
import { accionTopesDelMes, claveMes } from '../src/logica';

const ahora = new Date(2027, 3, 2, 10);

describe('cuándo preguntar por los topes al empezar un mes', () => {
  it('arma la clave del mes con dos dígitos', () => {
    expect(claveMes(new Date(2027, 0, 31))).toBe('2027-01');
    expect(claveMes(new Date(2027, 11, 1))).toBe('2027-12');
  });

  it('en el mismo mes no hace nada', () => {
    expect(accionTopesDelMes('2027-04', ahora, true, true, true)).toBe('nada');
  });

  it('la primera vez solo marca el mes, sin preguntar', () => {
    expect(accionTopesDelMes('', ahora, true, true, true)).toBe('marcar');
  });

  it('en un mes nuevo, con topes y reinicio mensual, pregunta', () => {
    expect(accionTopesDelMes('2027-03', ahora, true, true, true)).toBe('preguntar');
    expect(accionTopesDelMes('2026-12', ahora, true, true, true)).toBe('preguntar');
  });

  it('en un mes nuevo solo marca si no hay topes, si el reinicio mensual está apagado o si pidió no preguntar', () => {
    expect(accionTopesDelMes('2027-03', ahora, true, false, true)).toBe('marcar');
    expect(accionTopesDelMes('2027-03', ahora, false, true, true)).toBe('marcar');
    expect(accionTopesDelMes('2027-03', ahora, true, true, false)).toBe('marcar');
  });
});
