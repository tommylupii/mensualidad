import initSqlJs, { type Database } from 'sql.js';
import { describe, expect, it } from 'vitest';
import * as bd from '../src/db';
import * as dd from '../src/dbdeudas';
import * as dm from '../src/dbmetas';
import { DIAS_PAPELERA, eliminadosAnteriores, liberarEliminadosAnteriores, listarPapelera, restaurarDePapelera, vaciarPapeleraVieja } from '../src/dbpapelera';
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
const hoy = new Date('2027-02-01T12:00:00.000Z');

describe('papelera de movimientos eliminados', () => {
  it('un movimiento eliminado queda en la papelera y se restaura con su categoría', async () => {
    const db = await nueva();
    bd.guardar(db, [mov('1', { categoria: 'ocio', tipoUsuario: 'gasto' }), mov('2')]);
    bd.eliminarMovimiento(db, '1', hoy);
    expect(ids(db)).toEqual(['2']);
    const lista = listarPapelera(db);
    expect(lista.map((e) => e.id)).toEqual(['1']);
    expect(lista[0].borrado).toEqual(hoy);
    expect(lista[0].vence).toEqual(new Date(hoy.getTime() + DIAS_PAPELERA * 86_400_000));

    expect(restaurarDePapelera(db, '1')).toBe(true);
    expect(ids(db)).toEqual(['1', '2']);
    expect(bd.listar(db).find((m) => m.id === '1')).toMatchObject({ categoria: 'ocio', tipoUsuario: 'gasto', monto: 100 });
    expect(listarPapelera(db)).toEqual([]);
    expect([...bd.listarEliminados(db)]).toEqual([]);
    bd.guardar(db, [mov('1', { monto: 100 })]);
    expect(ids(db)).toEqual(['1', '2']);
  });

  it('mientras está en la papelera la sincronización no lo trae de nuevo', async () => {
    const db = await nueva();
    bd.guardar(db, [mov('1')]);
    bd.eliminarMovimiento(db, '1', hoy);
    bd.guardar(db, [mov('1')]);
    expect(ids(db)).toEqual([]);
    expect(listarPapelera(db)).toHaveLength(1);
  });

  it('restaura también los aportes, pagos, descartes y la deuda que se perdieron con él', async () => {
    const db = await nueva();
    bd.guardar(db, [mov('g'), mov('t', { operacion: 'partition_transfer' }), mov('u', { operacion: 'partition_transfer' })]);
    const meta = dm.crearMeta(db, { nombre: 'Viaje', centavos: 100000, fin: '2027-12-01', frecuencia: 'mes', inflacion: null }, new Date('2027-01-01T12:00:00'));
    dm.registrarAporte(db, meta.id, 10000, '2027-01-10', 't');
    dm.descartarMovimiento(db, 't');
    const d = dd.crearDeuda(db, 'g', 'Ana', 'debo', 5000);
    dd.registrarPago(db, d.id, 1000, '2027-01-11', 'u');
    const otra = dd.crearDeuda(db, 'u', 'Beto', 'debo', 2000);
    dd.descartarSugerenciaDeuda(db, otra.id, 't');
    dd.descartarSugerenciaDeuda(db, d.id, 'u');

    bd.eliminarMovimiento(db, 't', hoy);
    bd.eliminarMovimiento(db, 'g', hoy);
    expect(dd.listarDeudas(db).map((x) => x.persona)).toEqual(['Beto']);
    expect(dm.listarAportes(db)[0].movimiento).toBeNull();

    restaurarDePapelera(db, 't');
    expect(dm.listarAportes(db)[0].movimiento).toBe('t');
    expect(dm.listarDescartes(db).has('t')).toBe(true);
    expect(dd.listarDescartesDeuda(db).has(`${otra.id}|t`)).toBe(true);

    restaurarDePapelera(db, 'g');
    expect(dd.listarDeudas(db).map((x) => x.persona).sort()).toEqual(['Ana', 'Beto']);
    const pagos = dd.listarPagos(db);
    expect(pagos).toHaveLength(1);
    expect(pagos[0]).toMatchObject({ deuda: d.id, centavos: 1000, movimiento: 'u' });
    expect(dd.listarDescartesDeuda(db).has(`${d.id}|u`)).toBe(true);
    expect(listarPapelera(db)).toEqual([]);
  });

  it('no pisa un vínculo que cambió mientras estaba borrado', async () => {
    const db = await nueva();
    bd.guardar(db, [mov('t', { operacion: 'partition_transfer' }), mov('v', { operacion: 'partition_transfer' })]);
    const meta = dm.crearMeta(db, { nombre: 'Viaje', centavos: 100000, fin: '2027-12-01', frecuencia: 'mes', inflacion: null }, new Date('2027-01-01T12:00:00'));
    const a = dm.registrarAporte(db, meta.id, 10000, '2027-01-10', 't');
    bd.eliminarMovimiento(db, 't', hoy);
    dm.vincularAporte(db, a.id, 'v');
    restaurarDePapelera(db, 't');
    expect(dm.listarAportes(db)[0].movimiento).toBe('v');
  });

  it('restaurar algo que no está en la papelera no hace nada', async () => {
    const db = await nueva();
    expect(restaurarDePapelera(db, 'nada')).toBe(false);
  });

  it('eliminar un movimiento que no existe no deja nada en la papelera', async () => {
    const db = await nueva();
    bd.eliminarMovimiento(db, 'x', hoy);
    expect(listarPapelera(db)).toEqual([]);
    expect([...bd.listarEliminados(db)]).toEqual(['x']);
  });

  it('pasados 30 días se vacía, pero el movimiento sigue sin volver con la sincronización', async () => {
    const db = await nueva();
    bd.guardar(db, [mov('1'), mov('2')]);
    bd.eliminarMovimiento(db, '1', new Date('2027-01-01T12:00:00.000Z'));
    bd.eliminarMovimiento(db, '2', new Date('2027-01-20T12:00:00.000Z'));
    expect(vaciarPapeleraVieja(db, new Date('2027-01-30T12:00:00.000Z'))).toBe(false);
    expect(vaciarPapeleraVieja(db, new Date('2027-02-01T12:00:00.000Z'))).toBe(true);
    expect(listarPapelera(db).map((e) => e.id)).toEqual(['2']);
    bd.guardar(db, [mov('1')]);
    expect(ids(db)).toEqual([]);
    expect(vaciarPapeleraVieja(db, new Date('2027-02-01T12:00:00.000Z'))).toBe(false);
  });

  it('una base de la versión 11 migra y conserva todo', async () => {
    const SQL = await initSqlJs();
    const v11 = new SQL.Database();
    bd.preparar(v11);
    bd.guardar(v11, [mov('1')]);
    v11.run('DROP TABLE papelera');
    v11.run('PRAGMA user_version = 11');
    const db = new SQL.Database(v11.export());
    expect(bd.preparar(db)).toBe(true);
    expect(ids(db)).toEqual(['1']);
    bd.eliminarMovimiento(db, '1', hoy);
    expect(listarPapelera(db)).toHaveLength(1);
    expect(bd.preparar(new SQL.Database(db.export()))).toBe(false);
  });

  it('viaja en la copia exportada, y una copia vieja o dañada no la rompe', async () => {
    const origen = await nueva();
    bd.guardar(origen, [mov('1'), mov('2')]);
    bd.eliminarMovimiento(origen, '1', hoy);
    const copia = bd.exportar(origen);
    expect(JSON.parse(copia).papelera).toHaveLength(1);

    const destino = await nueva();
    bd.importar(destino, copia);
    expect(ids(destino)).toEqual(['2']);
    expect(listarPapelera(destino).map((e) => e.id)).toEqual(['1']);
    restaurarDePapelera(destino, '1');
    expect(ids(destino)).toEqual(['1', '2']);

    const vieja = JSON.parse(copia);
    delete vieja.papelera;
    const limpia = await nueva();
    bd.importar(limpia, JSON.stringify(vieja));
    expect(listarPapelera(limpia)).toEqual([]);

    const rota = JSON.parse(copia);
    rota.papelera = [7, null, { id: 'x', borrado: 'mal', datos: '{}' }, { id: 'y', borrado: hoy.toISOString(), datos: 'no es json' },
      { id: 'z', borrado: hoy.toISOString(), datos: JSON.stringify({ movimiento: { id: 'otro' } }) }, ...rota.papelera];
    const sana = await nueva();
    bd.importar(sana, JSON.stringify(rota));
    expect(listarPapelera(sana).map((e) => e.id)).toEqual(['1']);
  });

  it('importar una copia que marca como eliminado un movimiento local lo manda a la papelera', async () => {
    const origen = await nueva();
    bd.guardar(origen, [mov('1')]);
    bd.eliminarMovimiento(origen, '1', hoy);
    const copia = bd.exportar(origen);
    const destino = await nueva();
    bd.guardar(destino, [mov('1')]);
    bd.importar(destino, JSON.stringify({ ...JSON.parse(copia), papelera: [] }));
    expect(ids(destino)).toEqual([]);
    expect(listarPapelera(destino).map((e) => e.id)).toEqual(['1']);
  });
});

describe('eliminados anteriores a la papelera', () => {
  it('son los ocultos que ya no están en la papelera, y liberarlos deja que la sincronización los traiga', async () => {
    const db = await nueva();
    bd.guardar(db, [mov('1'), mov('2'), mov('3')]);
    bd.eliminarMovimiento(db, '1', new Date('2027-01-01T12:00:00.000Z'));
    bd.eliminarMovimiento(db, '2', hoy);
    bd.eliminarMovimiento(db, 'viejo');
    vaciarPapeleraVieja(db, new Date('2027-02-15T12:00:00.000Z'));
    expect(eliminadosAnteriores(db)).toEqual(['1', 'viejo']);
    expect(listarPapelera(db).map((e) => e.id)).toEqual(['2']);

    bd.eliminarMovimiento(db, '3', new Date('2027-02-15T12:00:00.000Z'));
    expect(eliminadosAnteriores(db)).toEqual(['1', 'viejo']);

    expect(liberarEliminadosAnteriores(db)).toBe(2);
    expect(eliminadosAnteriores(db)).toEqual([]);
    expect([...bd.listarEliminados(db)].sort()).toEqual(['2', '3']);
    bd.guardar(db, [mov('1'), mov('3'), mov('viejo')]);
    expect(ids(db)).toEqual(['1', 'viejo']);
  });

  it('sin eliminados anteriores no hay nada que liberar', async () => {
    const db = await nueva();
    expect(liberarEliminadosAnteriores(db)).toBe(0);
  });
});
