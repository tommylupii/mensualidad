import { describe, expect, it } from 'vitest';
import { candidatos, centavosDe, sugerenciasDe } from '../src/aportes';
import type { Movimiento } from '../src/logica';
import type { Aporte, Meta } from '../src/metas';

const YO = '111';
const HOY = new Date(2027, 0, 10, 15);
const mov = (id: string, extra: Partial<Movimiento> = {}): Movimiento => ({
  id, fuente: 'mercadopago', fecha: new Date(2027, 0, 10, 12).toISOString(), monto: 1000, devuelto: 0, moneda: 'ARS',
  estado: 'approved', operacion: 'partition_transfer', medio: '', pagador: YO, cobrador: YO, descripcion: '',
  categoria: null, tipoUsuario: null, ...extra,
});
const meta = (extra: Partial<Meta> = {}): Meta => ({
  id: 'm1', nombre: 'Viaje', centavos: 100000, inicio: '2027-01-01', fin: '2027-01-11', frecuencia: 'dia', inflacion: null, ...extra,
});
const aporte = (extra: Partial<Aporte> = {}): Aporte => ({ id: 'a1', meta: 'm1', fecha: '2027-01-10', centavos: 100000, movimiento: null, ...extra });
const nadie = new Set<string>();

describe('centavosDe', () => {
  it('descuenta lo devuelto y evita errores de coma flotante', () => {
    expect(centavosDe(mov('x', { monto: 10.1, devuelto: 0 }))).toBe(1010);
    expect(centavosDe(mov('x', { monto: 1000.1, devuelto: 0.2 }))).toBe(99990);
    expect(centavosDe(mov('x', { monto: 0.07 + 0.01 }))).toBe(8);
  });
});

describe('sugerencias para un traspaso', () => {
  const metas = [meta({ frecuencia: 'mes', fin: '2027-02-10' })];

  it('sugiere la meta cuando el monto es exactamente lo que le toca aportar', () => {
    const cuota = 100000;
    expect(sugerenciasDe(mov('mp:1', { monto: cuota / 100 }), YO, metas, [], nadie, HOY)).toEqual([{ meta: metas[0], aporte: null }]);
  });

  it('acepta un margen de hasta el 5 % hacia arriba o hacia abajo, y justo en el borde', () => {
    for (const monto of [1000, 1050, 950, 1049.99, 950.01]) {
      expect(sugerenciasDe(mov('mp:1', { monto }), YO, metas, [], nadie, HOY)).toHaveLength(1);
    }
  });

  it('no sugiere si el monto se pasa del 5 %', () => {
    for (const monto of [1050.01, 949.99, 500, 2000, 1]) {
      expect(sugerenciasDe(mov('mp:1', { monto }), YO, metas, [], nadie, HOY)).toEqual([]);
    }
  });

  it('muestra todas las metas que coinciden', () => {
    const dos = [meta({ id: 'a', nombre: 'A', frecuencia: 'mes', fin: '2027-02-10' }), meta({ id: 'b', nombre: 'B', frecuencia: 'mes', fin: '2027-02-10' }), meta({ id: 'c', nombre: 'C', centavos: 5000, frecuencia: 'mes', fin: '2027-02-10' })];
    expect(sugerenciasDe(mov('mp:1'), YO, dos, [], nadie, HOY).map((s) => s.meta.id)).toEqual(['a', 'b']);
  });

  it('solo mira traspasos aprobados, en pesos y con monto positivo', () => {
    const ok = mov('mp:1');
    expect(sugerenciasDe(ok, YO, metas, [], nadie, HOY)).toHaveLength(1);
    expect(sugerenciasDe(mov('mp:2', { operacion: 'regular_payment', pagador: YO, cobrador: '222' }), YO, metas, [], nadie, HOY)).toEqual([]);
    expect(sugerenciasDe(mov('mp:3', { operacion: 'regular_payment', pagador: '222', cobrador: YO }), YO, metas, [], nadie, HOY)).toEqual([]);
    expect(sugerenciasDe(mov('mp:4', { estado: 'pending' }), YO, metas, [], nadie, HOY)).toEqual([]);
    expect(sugerenciasDe(mov('mp:5', { moneda: 'USD' }), YO, metas, [], nadie, HOY)).toEqual([]);
    expect(sugerenciasDe(mov('mp:6', { monto: 0 }), YO, metas, [], nadie, HOY)).toEqual([]);
    expect(sugerenciasDe(mov('mp:7', { monto: 1000, devuelto: 1000 }), YO, metas, [], nadie, HOY)).toEqual([]);
  });

  it('respeta el tipo elegido por el usuario por encima del automático', () => {
    expect(sugerenciasDe(mov('mp:1', { tipoUsuario: 'gasto' }), YO, metas, [], nadie, HOY)).toEqual([]);
    expect(sugerenciasDe(mov('mp:2', { operacion: 'regular_payment', pagador: YO, cobrador: '222', tipoUsuario: 'traspaso' }), YO, metas, [], nadie, HOY)).toHaveLength(1);
  });

  it('no sugiere un movimiento anterior al inicio de la meta, pero sí uno del mismo día', () => {
    const antes = mov('mp:1', { fecha: new Date(2026, 11, 31, 23).toISOString() });
    const mismoDia = mov('mp:2', { fecha: new Date(2027, 0, 1, 0, 5).toISOString() });
    expect(sugerenciasDe(antes, YO, metas, [], nadie, HOY)).toEqual([]);
    expect(sugerenciasDe(mismoDia, YO, metas, [], nadie, HOY)).toHaveLength(1);
  });

  it('no sugiere lo ya declarado como no aporte ni lo ya vinculado a un aporte', () => {
    expect(sugerenciasDe(mov('mp:1'), YO, metas, [], new Set(['mp:1']), HOY)).toEqual([]);
    expect(sugerenciasDe(mov('mp:1'), YO, metas, [aporte({ movimiento: 'mp:1', centavos: 1 })], nadie, HOY)).toEqual([]);
  });

  it('las metas cumplidas o vencidas no se sugieren por su cuota', () => {
    const cumplida = meta({ frecuencia: 'mes', fin: '2027-02-10' });
    expect(sugerenciasDe(mov('mp:1'), YO, [cumplida], [aporte({ centavos: 100000, fecha: '2027-01-05' })], nadie, HOY)).toEqual([]);
    const vencida = meta({ fin: '2027-01-05', frecuencia: 'mes' });
    expect(sugerenciasDe(mov('mp:2'), YO, [vencida], [], nadie, HOY)).toEqual([]);
  });

  it('vincula también un aporte a mano dentro del margen y registra el monto real del traspaso', () => {
    const cargado = aporte({ id: 'a8', centavos: 98000, fecha: '2027-01-10' });
    const r = sugerenciasDe(mov('mp:1', { monto: 1000 }), YO, [meta({ frecuencia: 'mes', fin: '2027-02-10' })], [cargado], nadie, HOY);
    expect(r[0].aporte).toBe(cargado);
  });

  it('propone vincular un aporte ya cargado a mano ese mismo día en vez de duplicarlo', () => {
    const cargado = aporte({ id: 'a9', centavos: 100000, fecha: '2027-01-10' });
    const r = sugerenciasDe(mov('mp:1'), YO, [meta({ frecuencia: 'mes', fin: '2027-02-10' })], [cargado], nadie, HOY);
    expect(r).toEqual([{ meta: expect.objectContaining({ id: 'm1' }), aporte: cargado }]);
  });

  it('también vincula un aporte a mano de una meta que ya quedó cumplida con ese aporte', () => {
    const cargado = aporte({ centavos: 100000, fecha: '2027-01-10' });
    const r = sugerenciasDe(mov('mp:1'), YO, [meta()], [cargado], nadie, HOY);
    expect(r).toHaveLength(1);
    expect(r[0].aporte).toBe(cargado);
  });

  it('no vincula aportes de otro día, de otro monto ni ya vinculados a otro movimiento', () => {
    const m1 = [meta({ frecuencia: 'mes', fin: '2027-02-10' })];
    const base = { centavos: 100000, fecha: '2027-01-10' };
    expect(sugerenciasDe(mov('mp:1'), YO, m1, [aporte({ ...base, fecha: '2027-01-09' })], nadie, HOY).every((s) => s.aporte === null)).toBe(true);
    expect(sugerenciasDe(mov('mp:1'), YO, m1, [aporte({ ...base, centavos: 90000 })], nadie, HOY).every((s) => s.aporte === null)).toBe(true);
    expect(sugerenciasDe(mov('mp:1'), YO, m1, [aporte({ ...base, movimiento: 'mp:otro' })], nadie, HOY).every((s) => s.aporte === null)).toBe(true);
  });
});

describe('candidatos para revisar', () => {
  const metas = [meta({ frecuencia: 'mes', fin: '2027-02-10' })];

  it('lista solo los movimientos con alguna sugerencia, conservando el orden', () => {
    const movs = [mov('mp:1'), mov('mp:2', { monto: 5 }), mov('mp:3', { operacion: 'account_fund' }), mov('mp:4', { operacion: 'regular_payment', pagador: YO, cobrador: '222' })];
    expect(candidatos(movs, YO, metas, [], nadie, HOY).map((c) => c.movimiento.id)).toEqual(['mp:1', 'mp:3']);
  });

  it('está vacío sin metas o cuando todo ya fue resuelto', () => {
    expect(candidatos([mov('mp:1')], YO, [], [], nadie, HOY)).toEqual([]);
    expect(candidatos([mov('mp:1')], YO, metas, [], new Set(['mp:1']), HOY)).toEqual([]);
    expect(candidatos([mov('mp:1')], YO, metas, [aporte({ movimiento: 'mp:1', centavos: 1 })], nadie, HOY)).toEqual([]);
  });
});
