import initSqlJs, { type Database } from 'sql.js';
import { describe, expect, it } from 'vitest';
import * as bd from '../src/db';
import { actualizarPeriodos, listarPeriodos } from '../src/dbperiodos';
import { cortarPeriodos, type Movimiento } from '../src/logica';

const mov = (id: string, fecha: Date): Movimiento => ({
  id, fuente: 'mercadopago', fecha: fecha.toISOString(), monto: 100, devuelto: 0, moneda: 'ARS', estado: 'approved',
  operacion: 'regular_payment', medio: '', pagador: '111', cobrador: '222', descripcion: 'Compra', categoria: null, tipoUsuario: null,
});
async function nueva(): Promise<Database> {
  const SQL = await initSqlJs();
  const db = new SQL.Database();
  bd.preparar(db);
  bd.escribir(db, 'usuario', '111');
  return db;
}
const d = (a: number, m: number, dia: number, h = 0) => new Date(a, m - 1, dia, h);
const par = (t: { desde: Date | null; hasta: Date }) => [t.desde?.getTime() ?? null, t.hasta.getTime()];

describe('cortar períodos', () => {
  it('no corta nada si el período actual no avanzó o no tiene inicio', () => {
    expect(cortarPeriodos({ desde: d(2027, 3, 1), mensual: true }, { desde: d(2027, 3, 1), mensual: true })).toEqual([]);
    expect(cortarPeriodos({ desde: d(2027, 3, 9), mensual: true }, { desde: d(2027, 3, 1), mensual: true })).toEqual([]);
    expect(cortarPeriodos({ desde: d(2027, 3, 1), mensual: true }, { desde: null, mensual: false })).toEqual([]);
  });

  it('un cambio de mes cierra el mes anterior', () => {
    const t = cortarPeriodos({ desde: d(2027, 3, 1), mensual: true }, { desde: d(2027, 4, 1), mensual: true });
    expect(t.map(par)).toEqual([[d(2027, 3, 1).getTime(), d(2027, 4, 1).getTime()]]);
  });

  it('si pasaron varios meses cierra uno por uno', () => {
    const t = cortarPeriodos({ desde: d(2027, 1, 1), mensual: true }, { desde: d(2027, 4, 1), mensual: true });
    expect(t.map(par)).toEqual([
      [d(2027, 1, 1).getTime(), d(2027, 2, 1).getTime()],
      [d(2027, 2, 1).getTime(), d(2027, 3, 1).getTime()],
      [d(2027, 3, 1).getTime(), d(2027, 4, 1).getTime()],
    ]);
  });

  it('empezar de cero a mitad de mes cierra el tramo desde el 1', () => {
    const t = cortarPeriodos({ desde: d(2027, 3, 1), mensual: true }, { desde: d(2027, 3, 9, 8), mensual: true });
    expect(t.map(par)).toEqual([[d(2027, 3, 1).getTime(), d(2027, 3, 9, 8).getTime()]]);
  });

  it('un conteo que vence con el mes cierra hasta fin de mes', () => {
    const t = cortarPeriodos({ desde: d(2027, 3, 9, 8), mensual: true }, { desde: d(2027, 4, 1), mensual: true });
    expect(t.map(par)).toEqual([[d(2027, 3, 9, 8).getTime(), d(2027, 4, 1).getTime()]]);
  });

  it('sin reinicio mensual el período es uno solo, aunque pasen meses', () => {
    const t = cortarPeriodos({ desde: d(2027, 1, 5), mensual: false }, { desde: d(2027, 4, 20), mensual: false });
    expect(t.map(par)).toEqual([[d(2027, 1, 5).getTime(), d(2027, 4, 20).getTime()]]);
    const todo = cortarPeriodos({ desde: null, mensual: false }, { desde: d(2027, 4, 20), mensual: false });
    expect(todo.map(par)).toEqual([[null, d(2027, 4, 20).getTime()]]);
  });
});

describe('períodos guardados', () => {
  it('la primera vez recupera los meses anteriores desde el primer movimiento', async () => {
    const db = await nueva();
    bd.guardar(db, [mov('a', d(2027, 1, 20, 12)), mov('b', d(2027, 3, 3, 12))]);
    expect(actualizarPeriodos(db, d(2027, 4, 10, 12))).toBe(true);
    expect(listarPeriodos(db).map(par)).toEqual([
      [d(2027, 3, 1).getTime(), d(2027, 4, 1).getTime()],
      [d(2027, 2, 1).getTime(), d(2027, 3, 1).getTime()],
      [d(2027, 1, 1).getTime(), d(2027, 2, 1).getTime()],
    ]);
    expect(actualizarPeriodos(db, d(2027, 4, 11, 12))).toBe(false);
    expect(listarPeriodos(db)).toHaveLength(3);
  });

  it('en una base sin movimientos todavía no guarda nada, y recupera los meses cuando llegan los movimientos', async () => {
    const db = await nueva();
    expect(actualizarPeriodos(db, d(2027, 4, 10, 12))).toBe(false);
    expect(bd.leer(db, 'periodo_abierto')).toBe('');
    bd.guardar(db, [mov('a', d(2027, 2, 20, 12))]);
    expect(actualizarPeriodos(db, d(2027, 4, 10, 13))).toBe(true);
    expect(listarPeriodos(db)).toHaveLength(2);
  });

  it('sin reinicio mensual la primera vez no inventa períodos', async () => {
    const db = await nueva();
    bd.guardar(db, [mov('a', d(2027, 1, 20, 12))]);
    bd.escribir(db, 'reinicio_mensual', '0');
    actualizarPeriodos(db, d(2027, 4, 10, 12));
    expect(listarPeriodos(db)).toEqual([]);
  });

  it('empezar de cero cierra el tramo anterior y el cambio de mes cierra el del conteo', async () => {
    const db = await nueva();
    bd.guardar(db, [mov('a', d(2027, 3, 3, 12))]);
    actualizarPeriodos(db, d(2027, 3, 8, 12));
    expect(listarPeriodos(db)).toEqual([]);

    const pivote = d(2027, 3, 9, 8);
    bd.escribir(db, 'conteo_desde', pivote.toISOString());
    expect(actualizarPeriodos(db, d(2027, 3, 9, 9))).toBe(true);
    expect(listarPeriodos(db).map(par)).toEqual([[d(2027, 3, 1).getTime(), pivote.getTime()]]);

    actualizarPeriodos(db, d(2027, 4, 2, 9));
    expect(listarPeriodos(db).map(par)).toEqual([
      [pivote.getTime(), d(2027, 4, 1).getTime()],
      [d(2027, 3, 1).getTime(), pivote.getTime()],
    ]);
  });

  it('deshacer el empezar de cero no deja un período que se superponga con el actual', async () => {
    const db = await nueva();
    bd.guardar(db, [mov('a', d(2027, 3, 3, 12))]);
    actualizarPeriodos(db, d(2027, 3, 8, 12));
    bd.escribir(db, 'conteo_desde', d(2027, 3, 9, 8).toISOString());
    actualizarPeriodos(db, d(2027, 3, 9, 9));
    expect(listarPeriodos(db)).toHaveLength(1);
    bd.escribir(db, 'conteo_desde', '');
    actualizarPeriodos(db, d(2027, 3, 9, 10));
    expect(listarPeriodos(db)).toEqual([]);
  });

  it('un segundo empezar de cero reemplaza al período que se superponía', async () => {
    const db = await nueva();
    bd.guardar(db, [mov('a', d(2027, 3, 3, 12))]);
    actualizarPeriodos(db, d(2027, 3, 8, 12));
    bd.escribir(db, 'conteo_desde', d(2027, 3, 9, 8).toISOString());
    actualizarPeriodos(db, d(2027, 3, 9, 9));
    bd.escribir(db, 'conteo_desde', d(2027, 3, 15, 8).toISOString());
    actualizarPeriodos(db, d(2027, 3, 15, 9));
    expect(listarPeriodos(db).map(par)).toEqual([
      [d(2027, 3, 9, 8).getTime(), d(2027, 3, 15, 8).getTime()],
      [d(2027, 3, 1).getTime(), d(2027, 3, 9, 8).getTime()],
    ]);
  });

  it('apagar y prender el reinicio mensual no rompe ni duplica los períodos', async () => {
    const db = await nueva();
    bd.guardar(db, [mov('a', d(2027, 2, 3, 12))]);
    actualizarPeriodos(db, d(2027, 3, 8, 12));
    expect(listarPeriodos(db)).toHaveLength(1);
    bd.escribir(db, 'reinicio_mensual', '0');
    actualizarPeriodos(db, d(2027, 3, 9, 12));
    expect(listarPeriodos(db)).toHaveLength(1);
    bd.escribir(db, 'reinicio_mensual', '1');
    actualizarPeriodos(db, d(2027, 3, 10, 12));
    expect(listarPeriodos(db)).toHaveLength(1);
  });
});

describe('períodos: migración y copias', () => {
  it('una base de la versión 9 migra y conserva todo', async () => {
    const SQL = await initSqlJs();
    const v9 = new SQL.Database();
    bd.preparar(v9);
    bd.guardar(v9, [mov('1', d(2027, 3, 3, 12))]);
    v9.run('DROP TABLE periodos');
    v9.run('PRAGMA user_version = 9');
    const db = new SQL.Database(v9.export());
    expect(bd.preparar(db)).toBe(true);
    expect(bd.listar(db)).toHaveLength(1);
    expect(listarPeriodos(db)).toEqual([]);
    actualizarPeriodos(db, d(2027, 5, 2, 12));
    expect(listarPeriodos(db)).toHaveLength(2);
    expect(bd.preparar(new SQL.Database(db.export()))).toBe(false);
  });

  it('exporta y restaura los períodos, y una copia vieja o dañada no los rompe', async () => {
    const origen = await nueva();
    bd.guardar(origen, [mov('1', d(2027, 1, 3, 12))]);
    actualizarPeriodos(origen, d(2027, 3, 2, 12));
    const copia = bd.exportar(origen);
    expect(JSON.parse(copia).periodos).toHaveLength(2);

    const destino = await nueva();
    bd.importar(destino, copia);
    expect(listarPeriodos(destino).map(par)).toEqual(listarPeriodos(origen).map(par));
    bd.importar(destino, copia);
    expect(listarPeriodos(destino)).toHaveLength(2);

    const vieja = await nueva();
    bd.importar(vieja, JSON.stringify({ app: 'mensualidad', version: 8, movimientos: [] }));
    expect(listarPeriodos(vieja)).toEqual([]);

    const danada = await nueva();
    bd.importar(danada, JSON.stringify({
      app: 'mensualidad', version: 9, movimientos: [],
      periodos: [null, 5, { desde: 3, hasta: 'x' }, { desde: 'no', hasta: '2027-02-01T00:00:00.000Z' }, { desde: '2027-02-01T00:00:00.000Z', hasta: '2027-01-01T00:00:00.000Z' },
        { desde: '', hasta: '2027-02-01T00:00:00.000Z' }],
    }));
    expect(listarPeriodos(danada)).toHaveLength(1);
  });
});
