import { describe, expect, it } from 'vitest';
import { fechaYHora, horaDe } from '../src/dom';

describe('hora de los movimientos', () => {
  it('muestra la hora en 24 horas con ceros a la izquierda', () => {
    expect(horaDe(new Date(2026, 11, 26, 9, 5))).toBe('09:05');
    expect(horaDe(new Date(2026, 11, 26, 14, 32))).toBe('14:32');
    expect(horaDe(new Date(2026, 11, 26, 0, 0))).toBe('00:00');
    expect(horaDe(new Date(2026, 11, 26, 23, 59))).toBe('23:59');
  });

  it('une la fecha y la hora', () => {
    const texto = fechaYHora(new Date(2026, 11, 26, 14, 32), { weekday: 'long', day: 'numeric', month: 'long' });
    expect(texto).toMatch(/sábado, 26 de diciembre, 14:32$/);
  });
});
