import { describe, expect, it } from 'vitest';
import { plataAuto } from '../src/dom';
import {
  avanceMeta, totalMetas, cuotas, diasEntre, fechaATexto, leerPorcentaje, mesesEntre, objetivoEfectivo, parseFecha, periodos,
  type Aporte, type Meta,
} from '../src/metas';

const f = (texto: string) => parseFecha(texto) as Date;
const meta = (extra: Partial<Meta> = {}): Meta => ({
  id: 'm1', nombre: 'Viaje', centavos: 100000, inicio: '2027-01-01', fin: '2027-07-01', frecuencia: 'mes', inflacion: null, ...extra,
});
const aporte = (centavos: number, extra: Partial<Aporte> = {}): Aporte => ({ id: `a${centavos}`, meta: 'm1', fecha: '2027-01-02', centavos, ...extra });

describe('fechas', () => {
  it('lee y escribe fechas locales y rechaza las inválidas', () => {
    expect(fechaATexto(f('2027-03-09'))).toBe('2027-03-09');
    expect(f('2028-02-29').getDate()).toBe(29);
    for (const mala of ['', '2027-02-30', '2027-13-01', '27-01-01', '2027-1-1', 'hola', '2027-01-01T10:00']) {
      expect(parseFecha(mala), mala).toBeNull();
    }
  });

  it('cuenta los días entre dos fechas sin que importen las horas ni el cambio de hora', () => {
    expect(diasEntre(f('2027-01-01'), f('2027-01-31'))).toBe(30);
    expect(diasEntre(new Date(2027, 0, 1, 23, 59), new Date(2027, 0, 2, 0, 1))).toBe(1);
    expect(diasEntre(f('2027-03-01'), f('2027-02-01'))).toBe(-28);
    expect(diasEntre(f('2026-12-31'), f('2028-12-31'))).toBe(731);
  });
});

describe('meses entre fechas', () => {
  it('cuenta meses calendario y redondea para arriba si sobran días', () => {
    expect(mesesEntre(f('2027-01-01'), f('2027-07-01'))).toBe(6);
    expect(mesesEntre(f('2027-01-01'), f('2027-07-15'))).toBe(7);
    expect(mesesEntre(f('2027-01-01'), f('2027-01-02'))).toBe(1);
    expect(mesesEntre(f('2026-11-15'), f('2027-02-14'))).toBe(3);
    expect(mesesEntre(f('2026-11-15'), f('2027-02-15'))).toBe(3);
    expect(mesesEntre(f('2026-11-15'), f('2027-02-16'))).toBe(4);
  });

  it('maneja fin de mes y años bisiestos', () => {
    expect(mesesEntre(f('2027-01-31'), f('2027-02-28'))).toBe(1);
    expect(mesesEntre(f('2027-01-31'), f('2027-03-31'))).toBe(2);
    expect(mesesEntre(f('2028-02-29'), f('2029-02-28'))).toBe(12);
  });

  it('da cero si la fecha no es posterior', () => {
    expect(mesesEntre(f('2027-01-01'), f('2027-01-01'))).toBe(0);
    expect(mesesEntre(f('2027-05-01'), f('2027-01-01'))).toBe(0);
  });
});

describe('cuánto ahorrar por período', () => {
  it('calcula la cuota por día, semana y mes para llegar a la fecha', () => {
    const hoy = f('2027-01-01');
    const fin = f('2027-07-01');
    expect(periodos(hoy, fin, 'dia')).toBe(181);
    expect(periodos(hoy, fin, 'semana')).toBe(26);
    expect(periodos(hoy, fin, 'mes')).toBe(6);
    expect(cuotas(100000, hoy, fin)).toEqual({ dia: 553, semana: 3847, mes: 16667 });
  });

  it('redondea hacia arriba para no quedarse corto', () => {
    const c = cuotas(100000, f('2027-01-01'), f('2027-07-01'))!;
    expect(c.dia * 181).toBeGreaterThanOrEqual(100000);
    expect(c.semana * 26).toBeGreaterThanOrEqual(100000);
    expect(c.mes * 6).toBeGreaterThanOrEqual(100000);
  });

  it('no hay cuotas si ya pasó la fecha o no falta nada', () => {
    expect(cuotas(100, f('2027-07-01'), f('2027-07-01'))).toBeNull();
    expect(cuotas(100, f('2027-07-02'), f('2027-07-01'))).toBeNull();
    expect(cuotas(0, f('2027-01-01'), f('2027-07-01'))).toBeNull();
  });

  it('con un solo día por delante hay un solo período de cada tipo', () => {
    expect(cuotas(5000, f('2027-06-30'), f('2027-07-01'))).toEqual({ dia: 5000, semana: 5000, mes: 5000 });
  });
});

describe('inflación opcional', () => {
  it('sin inflación el objetivo es el monto fijo', () => {
    expect(objetivoEfectivo(meta())).toBe(100000);
    expect(objetivoEfectivo(meta({ inflacion: 0 }))).toBe(100000);
  });

  it('con inflación el objetivo crece con los meses hasta la fecha límite', () => {
    const anual = objetivoEfectivo(meta({ inicio: '2027-01-01', fin: '2028-01-01', inflacion: 2 }));
    expect(anual / 100000).toBeCloseTo(Math.pow(1.02, 365 / 30.4375), 3);
    expect(anual).toBeGreaterThan(125000);
    const corta = objetivoEfectivo(meta({ inicio: '2027-01-01', fin: '2027-02-01', inflacion: 2 }));
    expect(corta).toBeGreaterThan(100000);
    expect(corta).toBeLessThan(anual);
  });

  it('las cuotas se calculan sobre el objetivo ajustado', () => {
    const a = avanceMeta(meta({ inflacion: 3 }), [], f('2027-01-01'));
    expect(a.objetivo).toBeGreaterThan(100000);
    expect(a.cuotas!.mes * 6).toBeGreaterThanOrEqual(a.objetivo);
  });
});

describe('estado y avance de una meta', () => {
  const hoyMitad = f('2027-04-01');

  it('suma solo los aportes de esa meta', () => {
    const a = avanceMeta(meta(), [aporte(1000), aporte(2500), aporte(9999, { meta: 'otra' })], hoyMitad);
    expect(a.aportado).toBe(3500);
    expect(a.falta).toBe(96500);
    expect(a.porcentaje).toBeCloseTo(3.5);
  });

  it('está al día si lo aportado alcanza lo esperado para esta fecha', () => {
    const a = avanceMeta(meta(), [aporte(50000)], hoyMitad);
    expect(a.estado).toBe('al_dia');
    expect(a.cuota).toBe(a.cuotas!.mes);
  });

  it('está atrasada si aportó menos de lo esperado, y la cuota se reparte sobre lo que falta', () => {
    const a = avanceMeta(meta(), [aporte(10000)], hoyMitad);
    expect(a.estado).toBe('atrasada');
    expect(a.cuotas).toEqual(cuotas(90000, hoyMitad, f('2027-07-01')));
  });

  it('al empezar, sin aportes, todavía está al día', () => {
    expect(avanceMeta(meta(), [], f('2027-01-01')).estado).toBe('al_dia');
  });

  it('queda cumplida al llegar o pasarse del objetivo, aunque sea antes o después de la fecha', () => {
    expect(avanceMeta(meta(), [aporte(100000)], hoyMitad)).toMatchObject({ estado: 'cumplida', falta: 0, cuotas: null, cuota: null });
    expect(avanceMeta(meta(), [aporte(60000), aporte(60000)], hoyMitad).estado).toBe('cumplida');
    expect(avanceMeta(meta(), [aporte(100000)], f('2028-01-01')).estado).toBe('cumplida');
  });

  it('el día de la fecha límite todavía se puede cumplir y al día siguiente queda vencida', () => {
    expect(avanceMeta(meta(), [aporte(10000)], f('2027-07-01')).estado).toBe('atrasada');
    const vencida = avanceMeta(meta(), [aporte(10000)], f('2027-07-02'));
    expect(vencida).toMatchObject({ estado: 'vencida', falta: 90000, cuotas: null });
  });

  it('extender el plazo la vuelve a activar', () => {
    const extendida = meta({ fin: '2027-12-01' });
    expect(avanceMeta(extendida, [aporte(10000)], f('2027-07-02')).estado).toBe('atrasada');
  });

  it('tolera una fecha dañada sin romperse', () => {
    expect(avanceMeta(meta({ fin: 'x' }), [], hoyMitad).estado).toBe('vencida');
  });
});

describe('leerPorcentaje', () => {
  it('entiende coma, punto y el símbolo %, y trata lo vacío como cero', () => {
    expect(leerPorcentaje('2')).toBe(2);
    expect(leerPorcentaje('2,5')).toBe(2.5);
    expect(leerPorcentaje(' 3.75 % ')).toBe(3.75);
    expect(leerPorcentaje('')).toBe(0);
    expect(leerPorcentaje('   ')).toBe(0);
  });

  it('devuelve NaN con lo que no es un número positivo', () => {
    for (const malo of ['abc', '-2', '2,5,1', '1e3', '%%', '2 3']) expect(leerPorcentaje(malo), malo).toBeNaN();
  });
});

describe('plataAuto', () => {
  it('muestra centavos solo cuando el monto es chico', () => {
    expect(plataAuto(5.53, 'ARS')).toContain('5,53');
    expect(plataAuto(99.5, 'ARS')).toContain('99,50');
    expect(plataAuto(16667, 'ARS')).not.toContain(',');
    expect(plataAuto(100, 'ARS')).not.toContain(',');
    expect(plataAuto(0, 'ARS')).not.toContain(',');
    expect(plataAuto(7, 'ARS')).not.toContain(',');
    expect(plataAuto(-250.4, 'ARS')).not.toContain(',');
  });
});

describe('total de todas las metas', () => {
  const hoy = f('2027-02-01');

  it('sin metas no hay nada que sumar', () => {
    expect(totalMetas([], [], hoy)).toEqual({ cantidad: 0, aportado: 0, objetivo: 0, porcentaje: 0 });
  });

  it('suma lo aportado y los objetivos de todas las metas', () => {
    const metas = [meta(), meta({ id: 'm2', centavos: 300000 })];
    const aportes = [aporte(50000), aporte(100000, { meta: 'm2', id: 'b' })];
    const t = totalMetas(metas, aportes, hoy);
    expect(t).toMatchObject({ cantidad: 2, aportado: 150000, objetivo: 400000 });
    expect(t.porcentaje).toBeCloseTo(37.5, 6);
  });

  it('lo que pasa del objetivo de una meta no tapa lo que falta en otra', () => {
    const metas = [meta(), meta({ id: 'm2', centavos: 100000 })];
    const t = totalMetas(metas, [aporte(250000)], hoy);
    expect(t.aportado).toBe(100000);
    expect(t.porcentaje).toBeCloseTo(50, 6);
  });

  it('usa el objetivo ajustado por inflación', () => {
    const t = totalMetas([meta({ inflacion: 10 })], [], hoy);
    expect(t.objetivo).toBe(avanceMeta(meta({ inflacion: 10 }), [], hoy).objetivo);
    expect(t.objetivo).toBeGreaterThan(100000);
  });
});
