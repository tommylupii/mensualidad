import initSqlJs, { type Database } from 'sql.js';
import { describe, expect, it } from 'vitest';
import * as bd from '../src/db';
import * as dd from '../src/dbdeudas';
import * as dm from '../src/dbmetas';
import type { Movimiento } from '../src/logica';

const YO = '111';
const mov = (id: string, extra: Partial<Movimiento> = {}): Movimiento => ({
  id, fuente: 'mercadopago', fecha: '2027-01-10T12:00:00.000Z', monto: 100, devuelto: 0, moneda: 'ARS', estado: 'approved',
  operacion: 'regular_payment', medio: '', pagador: YO, cobrador: '222', descripcion: 'Cena', categoria: null, tipoUsuario: null, ...extra,
});
async function nueva(): Promise<Database> {
  const SQL = await initSqlJs();
  const db = new SQL.Database();
  bd.preparar(db);
  bd.escribir(db, 'usuario', YO);
  return db;
}
const ids = (db: Database) => bd.listar(db).map((m) => m.id).sort();

describe('eliminar movimientos', () => {
  it('lo borra y la sincronización no lo trae de nuevo, pero sí los demás', async () => {
    const db = await nueva();
    bd.guardar(db, [mov('1'), mov('2')]);
    bd.eliminarMovimiento(db, '1');
    expect(ids(db)).toEqual(['2']);
    bd.guardar(db, [mov('1'), mov('2'), mov('3')]);
    expect(ids(db)).toEqual(['2', '3']);
    expect([...bd.listarEliminados(db)]).toEqual(['1']);
  });

  it('eliminar uno inexistente no falla y lo recuerda', async () => {
    const db = await nueva();
    bd.eliminarMovimiento(db, 'x');
    bd.guardar(db, [mov('x')]);
    expect(ids(db)).toEqual([]);
  });

  it('suelta los aportes y pagos vinculados sin perderlos y borra su deuda', async () => {
    const db = await nueva();
    bd.guardar(db, [mov('g'), mov('t', { operacion: 'partition_transfer' }), mov('u', { operacion: 'partition_transfer' })]);
    const meta = dm.crearMeta(db, { nombre: 'Viaje', centavos: 100000, fin: '2027-12-01', frecuencia: 'mes', inflacion: null }, new Date('2027-01-01T12:00:00'));
    dm.registrarAporte(db, meta.id, 10000, '2027-01-10', 't');
    dm.descartarMovimiento(db, 't');
    const d = dd.crearDeuda(db, 'g', 'Ana', 'debo', 5000);
    dd.registrarPago(db, d.id, 1000, '2027-01-11', 'u');
    const otra = dd.crearDeuda(db, 'u', 'Beto', 'debo', 2000);
    dd.descartarSugerenciaDeuda(db, otra.id, 't');

    bd.eliminarMovimiento(db, 't');
    expect(dm.listarAportes(db)).toHaveLength(1);
    expect(dm.listarAportes(db)[0].movimiento).toBeNull();
    expect(dm.listarDescartes(db).size).toBe(0);
    expect(dd.listarDescartesDeuda(db).size).toBe(0);

    bd.eliminarMovimiento(db, 'u');
    expect(dd.listarPagos(db)[0].movimiento).toBeNull();
    expect(dd.listarDeudas(db).map((x) => x.persona)).toEqual(['Ana']);

    bd.eliminarMovimiento(db, 'g');
    expect(dd.listarDeudas(db)).toEqual([]);
    expect(dd.listarPagos(db)).toEqual([]);
  });

  it('va en la copia exportada y al restaurar borra lo que la copia ya había eliminado', async () => {
    const origen = await nueva();
    bd.guardar(origen, [mov('1'), mov('2')]);
    bd.eliminarMovimiento(origen, '1');
    const copia = bd.exportar(origen);
    expect(JSON.parse(copia).eliminados).toEqual(['1']);

    const destino = await nueva();
    bd.guardar(destino, [mov('1'), mov('3')]);
    bd.importar(destino, copia);
    expect(ids(destino)).toEqual(['2', '3']);
  });

  it('las copias viejas sin eliminados se restauran sin errores', async () => {
    const db = await nueva();
    bd.importar(db, JSON.stringify({ app: 'mensualidad', version: 7, movimientos: [] }));
    expect(bd.listarEliminados(db).size).toBe(0);
  });

  it('una base de la versión 8 migra y conserva todo', async () => {
    const SQL = await initSqlJs();
    const v8 = new SQL.Database();
    bd.preparar(v8);
    bd.guardar(v8, [mov('1')]);
    v8.run('DROP TABLE eliminados');
    v8.run('PRAGMA user_version = 8');
    const db = new SQL.Database(v8.export());
    expect(bd.preparar(db)).toBe(true);
    expect(ids(db)).toEqual(['1']);
    bd.eliminarMovimiento(db, '1');
    expect(bd.preparar(new SQL.Database(db.export()))).toBe(false);
  });
});
