import initSqlJs, { type Database } from 'sql.js';
import { describe, expect, it } from 'vitest';
import * as bd from '../src/db';
import { aFechaLocal, cuenta, deFechaLocal, esManual, tipoDe, tituloDe, totales, type Movimiento } from '../src/logica';

const YO = '111';
const FECHA = '2027-01-10T15:00:00.000Z';
async function nueva(): Promise<Database> {
  const SQL = await initSqlJs();
  const db = new SQL.Database();
  bd.preparar(db);
  bd.escribir(db, 'usuario', YO);
  return db;
}
const mp = (id: string): Movimiento => ({
  id, fuente: 'mercadopago', fecha: FECHA, monto: 100, devuelto: 0, moneda: 'ARS', estado: 'approved',
  operacion: 'regular_payment', medio: '', pagador: YO, cobrador: '222', descripcion: 'Cena', categoria: null, tipoUsuario: null,
});

describe('movimientos a mano', () => {
  it('un gasto a mano cuenta, es gasto y queda marcado como a mano', async () => {
    const db = await nueva();
    const id = bd.crearManual(db, YO, { tipo: 'gasto', centavos: 150050, descripcion: ' Verdulería ', fecha: FECHA });
    const m = bd.listar(db).find((x) => x.id === id)!;
    expect(id.startsWith('mano:')).toBe(true);
    expect(esManual(m)).toBe(true);
    expect(cuenta(m)).toBe(true);
    expect(tipoDe(m, YO)).toBe('gasto');
    expect(m.monto).toBe(1500.5);
    expect(m.descripcion).toBe('Verdulería');
    expect(m.moneda).toBe('ARS');
    expect(tituloDe(m)).toBe('Verdulería');
  });

  it('un ingreso a mano suma como ingreso', async () => {
    const db = await nueva();
    bd.crearManual(db, YO, { tipo: 'ingreso', centavos: 200000, descripcion: 'Venta', fecha: FECHA });
    const t = [...totales(bd.listar(db).filter(cuenta), YO)];
    expect(t).toEqual([['ARS', expect.objectContaining({ ingresos: 2000, gastos: 0 })]]);
  });

  it('puede traer categoría (que se recuerda), y si no, aplica la regla de esa descripción', async () => {
    const db = await nueva();
    const a = bd.crearManual(db, YO, { tipo: 'gasto', centavos: 100, descripcion: 'Kiosco', fecha: FECHA }, 'ocio');
    expect(bd.listar(db).find((m) => m.id === a)!.categoria).toBe('ocio');
    const b = bd.crearManual(db, YO, { tipo: 'gasto', centavos: 100, descripcion: 'Kiosco', fecha: FECHA });
    expect(bd.listar(db).find((m) => m.id === b)!.categoria).toBe('ocio');
  });

  it('valida monto, descripción, fecha y tipo', async () => {
    const db = await nueva();
    const ok = { tipo: 'gasto' as const, centavos: 100, descripcion: 'a', fecha: FECHA };
    expect(() => bd.crearManual(db, YO, { ...ok, centavos: 0 })).toThrow('monto');
    expect(() => bd.crearManual(db, YO, { ...ok, centavos: 1.5 })).toThrow('monto');
    expect(() => bd.crearManual(db, YO, { ...ok, descripcion: '  ' })).toThrow('descripción');
    expect(() => bd.crearManual(db, YO, { ...ok, fecha: 'hola' })).toThrow('fecha');
    expect(() => bd.crearManual(db, YO, { ...ok, tipo: 'traspaso' as never })).toThrow('tipo');
    expect(bd.listar(db)).toEqual([]);
  });

  it('se puede cambiar monto, fecha y descripción, pero no los de Mercado Pago', async () => {
    const db = await nueva();
    bd.guardar(db, [mp('mp:1')]);
    const id = bd.crearManual(db, YO, { tipo: 'gasto', centavos: 100, descripcion: 'Uno', fecha: FECHA });
    bd.actualizarManual(db, YO, id, { tipo: 'ingreso', centavos: 250, descripcion: 'Dos', fecha: '2027-01-11T10:00:00.000Z' });
    const m = bd.listar(db).find((x) => x.id === id)!;
    expect([m.monto, m.descripcion, m.fecha, tipoDe(m, YO)]).toEqual([2.5, 'Dos', '2027-01-11T10:00:00.000Z', 'ingreso']);
    expect(() => bd.actualizarManual(db, YO, 'mp:1', { tipo: 'gasto', centavos: 1, descripcion: 'x', fecha: FECHA })).toThrow('a mano');
    expect(bd.listar(db).find((x) => x.id === 'mp:1')!.monto).toBe(100);
  });

  it('la sincronización no los toca y se pueden eliminar', async () => {
    const db = await nueva();
    const id = bd.crearManual(db, YO, { tipo: 'gasto', centavos: 100, descripcion: 'Uno', fecha: FECHA });
    bd.guardar(db, [mp('mp:1'), mp('mp:2')]);
    expect(bd.listar(db).map((m) => m.id)).toContain(id);
    bd.eliminarMovimiento(db, id);
    expect(bd.listar(db).map((m) => m.id).sort()).toEqual(['mp:1', 'mp:2']);
  });

  it('viajan en la copia exportada y se restauran como a mano', async () => {
    const db = await nueva();
    const id = bd.crearManual(db, YO, { tipo: 'gasto', centavos: 100, descripcion: 'Uno', fecha: FECHA }, 'ocio');
    const copia = bd.exportar(db);
    const otra = await nueva();
    bd.importar(otra, copia);
    const m = bd.listar(otra).find((x) => x.id === id)!;
    expect([esManual(m), m.categoria, m.monto]).toEqual([true, 'ocio', 1]);
  });
});

describe('fecha local del formulario', () => {
  const ahora = new Date(2027, 0, 20, 15, 0, 0);
  it('va y vuelve sin cambiar la hora', () => {
    const d = new Date(2027, 0, 5, 9, 7);
    expect(aFechaLocal(d)).toBe('2027-01-05T09:07');
    expect(new Date(deFechaLocal('2027-01-05T09:07', ahora)!).getTime()).toBe(d.getTime());
  });
  it('rechaza basura, fechas imposibles y futuras', () => {
    expect(deFechaLocal('', ahora)).toBeNull();
    expect(deFechaLocal('2027-02-31T10:00', ahora)).toBeNull();
    expect(deFechaLocal('2027-01-21T10:00', ahora)).toBeNull();
    expect(deFechaLocal('2027-01-20T15:00', ahora)).not.toBeNull();
  });
});
