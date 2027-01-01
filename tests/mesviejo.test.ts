import { describe, expect, it } from 'vitest';
import { mesMasViejo, type Movimiento } from '../src/logica';

const mov = (fecha: string) => ({ fecha }) as Movimiento;

describe('mes más viejo', () => {
  it('no depende del orden en que se guardaron', () => {
    const movs = [mov('2026-11-15T12:00:00Z'), mov('2026-03-15T12:00:00Z'), mov('2027-01-15T12:00:00Z')];
    expect(mesMasViejo(movs, '2027-01')).toBe('2026-03');
  });

  it('sin movimientos es el actual', () => {
    expect(mesMasViejo([], '2027-01')).toBe('2027-01');
  });
});
