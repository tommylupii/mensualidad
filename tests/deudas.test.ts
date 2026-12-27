import initSqlJs, { type Database } from 'sql.js';
import { describe, expect, it } from 'vitest';
import * as bd from '../src/db';
import * as dd from '../src/dbdeudas';
import { porPersona, saldo, sugerenciasDeuda, totalesDeuda } from '../src/deudas';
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

describe('deudas: crear y validar', () => {
  it('crea una deuda sobre un gasto y calcula el saldo', async () => {
    const db = await nueva();
    bd.guardar(db, [mov('1')]);
    const d = dd.crearDeuda(db, '1', '  Ana   Pérez ', 'debo', 4000);
    expect(d.persona).toBe('Ana Pérez');
    expect(saldo(d, dd.listarPagos(db))).toBe(4000);
    expect(dd.listarDeudas(db)).toHaveLength(1);
  });

  it('rechaza datos inválidos', async () => {
    const db = await nueva();
    bd.guardar(db, [mov('1'), mov('2', { moneda: 'USD' })]);
    expect(() => dd.crearDeuda(db, '1', ' ', 'debo', 100)).toThrow('nombre');
    expect(() => dd.crearDeuda(db, '1', 'Ana', 'otro' as never, 100)).toThrow('debés o te deben');
    expect(() => dd.crearDeuda(db, '1', 'Ana', 'debo', 0)).toThrow('mayor que cero');
    expect(() => dd.crearDeuda(db, '1', 'Ana', 'debo', 10001)).toThrow('mayor que el gasto');
    expect(() => dd.crearDeuda(db, 'nada', 'Ana', 'debo', 100)).toThrow('no existe');
    expect(() => dd.crearDeuda(db, '2', 'Ana', 'debo', 100)).toThrow('pesos');
    dd.crearDeuda(db, '1', 'Ana', 'debo', 100);
    expect(() => dd.crearDeuda(db, '1', 'Beto', 'debo', 100)).toThrow('ya tiene una deuda');
  });

  it('actualiza sin bajar de lo ya devuelto y borra con sus pagos', async () => {
    const db = await nueva();
    bd.guardar(db, [mov('1')]);
    const d = dd.crearDeuda(db, '1', 'Ana', 'debo', 6000);
    dd.registrarPago(db, d.id, 2000, '2027-01-12');
    expect(() => dd.actualizarDeuda(db, d.id, 'Ana', 'debo', 1000)).toThrow('ya se devolvió');
    dd.actualizarDeuda(db, d.id, 'Ana María', 'me_deben', 5000);
    expect(dd.listarDeudas(db)[0]).toMatchObject({ persona: 'Ana María', sentido: 'me_deben', centavos: 5000 });
    dd.borrarDeuda(db, d.id);
    expect(dd.listarDeudas(db)).toEqual([]);
    expect(dd.listarPagos(db)).toEqual([]);
  });
});

describe('deudas: pagos', () => {
  it('registra pagos parciales y salda el resto', async () => {
    const db = await nueva();
    bd.guardar(db, [mov('1')]);
    const d = dd.crearDeuda(db, '1', 'Ana', 'debo', 6000);
    dd.registrarPago(db, d.id, 2000, '2027-01-12');
    expect(saldo(d, dd.listarPagos(db))).toBe(4000);
    expect(() => dd.registrarPago(db, d.id, 4001, '2027-01-12')).toThrow('más de lo que falta');
    expect(() => dd.registrarPago(db, d.id, 100, 'ayer')).toThrow('fecha');
    dd.saldarDeuda(db, d.id, '2027-01-13');
    expect(saldo(d, dd.listarPagos(db))).toBe(0);
    expect(() => dd.saldarDeuda(db, d.id, '2027-01-14')).toThrow('saldada');
  });

  it('un movimiento solo puede pagar una vez', async () => {
    const db = await nueva();
    bd.guardar(db, [mov('1'), mov('2', { descripcion: 'Taxi' }), mov('9', { operacion: 'partition_transfer' })]);
    const a = dd.crearDeuda(db, '1', 'Ana', 'debo', 5000);
    const b = dd.crearDeuda(db, '2', 'Beto', 'debo', 5000);
    dd.registrarPago(db, a.id, 5000, '2027-01-12', '9');
    expect(() => dd.registrarPago(db, b.id, 5000, '2027-01-12', '9')).toThrow('ya está registrado');
    dd.borrarPago(db, dd.listarPagos(db)[0].id);
    dd.registrarPago(db, b.id, 5000, '2027-01-12', '9');
  });
});

describe('deudas: resumen y sugerencias', () => {
  it('agrupa por persona sin distinguir mayúsculas ni tildes y separa los sentidos', async () => {
    const db = await nueva();
    bd.guardar(db, [mov('1'), mov('2'), mov('3')]);
    const a = dd.crearDeuda(db, '1', 'Ana', 'debo', 3000);
    dd.crearDeuda(db, '2', 'ANA', 'me_deben', 1000);
    dd.crearDeuda(db, '3', 'Beto', 'debo', 500);
    dd.registrarPago(db, a.id, 500, '2027-01-11');
    const deudas = dd.listarDeudas(db);
    const pagos = dd.listarPagos(db);
    expect(porPersona(deudas, pagos).map((g) => [g.persona, g.debo, g.meDeben])).toEqual([['Ana', 2500, 1000], ['Beto', 500, 0]]);
    expect(totalesDeuda(deudas, pagos)).toEqual({ debo: 3000, meDeben: 1000 });
  });

  it('sugiere traspasos parecidos al saldo, posteriores al gasto, sin repetir ni descartados', async () => {
    const db = await nueva();
    bd.guardar(db, [
      mov('1'),
      mov('t1', { operacion: 'partition_transfer', monto: 59, fecha: '2027-01-12T10:00:00.000Z' }),
      mov('t2', { operacion: 'partition_transfer', monto: 80, fecha: '2027-01-12T10:00:00.000Z' }),
      mov('t3', { operacion: 'partition_transfer', monto: 60, fecha: '2027-01-01T10:00:00.000Z' }),
      mov('g', { monto: 60, fecha: '2027-01-12T10:00:00.000Z' }),
    ]);
    const d = dd.crearDeuda(db, '1', 'Ana', 'debo', 6000);
    const todos = () => bd.listar(db);
    const sug = () => sugerenciasDeuda(todos(), YO, dd.listarDeudas(db), dd.listarPagos(db), dd.listarDescartesDeuda(db));
    expect(sug().map((s) => s.movimiento.id)).toEqual(['t1']);
    dd.descartarSugerenciaDeuda(db, d.id, 't1');
    expect(sug()).toEqual([]);
  });

  it('una deuda saldada no genera sugerencias', async () => {
    const db = await nueva();
    bd.guardar(db, [mov('1'), mov('t1', { operacion: 'partition_transfer', monto: 60, fecha: '2027-01-12T10:00:00.000Z' })]);
    const d = dd.crearDeuda(db, '1', 'Ana', 'debo', 6000);
    dd.saldarDeuda(db, d.id, '2027-01-12');
    expect(sugerenciasDeuda(bd.listar(db), YO, dd.listarDeudas(db), dd.listarPagos(db), new Set())).toEqual([]);
  });
});

describe('deudas: migración y copias', () => {
  it('una base de la versión 7 migra y conserva todo', async () => {
    const SQL = await initSqlJs();
    const v7 = new SQL.Database();
    bd.preparar(v7);
    bd.guardar(v7, [mov('1')]);
    v7.run('DROP TABLE deudas; DROP TABLE pagos_deuda; DROP TABLE descartes_deuda');
    v7.run('PRAGMA user_version = 7');
    const db = new SQL.Database(v7.export());
    expect(bd.preparar(db)).toBe(true);
    expect(bd.listar(db)).toHaveLength(1);
    expect(dd.listarDeudas(db)).toEqual([]);
    dd.crearDeuda(db, '1', 'Ana', 'debo', 100);
    expect(bd.preparar(new SQL.Database(db.export()))).toBe(false);
  });

  it('exporta y restaura deudas, pagos y descartes, tolerando datos dañados', async () => {
    const origen = await nueva();
    bd.guardar(origen, [mov('1'), mov('2'), mov('t', { operacion: 'partition_transfer' })]);
    const d = dd.crearDeuda(origen, '1', 'Ana', 'debo', 6000);
    dd.registrarPago(origen, d.id, 1000, '2027-01-12', 't');
    dd.descartarSugerenciaDeuda(origen, d.id, '2');
    const copia = bd.exportar(origen);
    expect(copia).not.toContain('SECRETO');

    const destino = await nueva();
    bd.importar(destino, copia);
    expect(dd.listarDeudas(destino)).toEqual(dd.listarDeudas(origen));
    expect(dd.listarPagos(destino)).toEqual(dd.listarPagos(origen));
    expect([...dd.listarDescartesDeuda(destino)]).toEqual([`${d.id}|2`]);
    bd.importar(destino, copia);
    expect(dd.listarDeudas(destino)).toHaveLength(1);

    const rara = JSON.stringify({
      app: 'mensualidad', version: 7, movimientos: [],
      deudas: [{ id: 'x', movimiento: 'no-existe', persona: 'A', sentido: 'debo', centavos: 5 }, null, 'texto', { id: 5 }],
      pagosDeuda: [{ id: 'p', deuda: 'x', fecha: '2027-01-01', centavos: 1 }, 7], descartesDeuda: [1, 'sin-barra'],
    });
    const limpia = await nueva();
    bd.importar(limpia, rara);
    expect(dd.listarDeudas(limpia)).toEqual([]);
    expect(dd.listarPagos(limpia)).toEqual([]);
  });

  it('las copias viejas sin deudas se restauran sin errores', async () => {
    const db = await nueva();
    bd.importar(db, JSON.stringify({ app: 'mensualidad', version: 6, movimientos: [] }));
    expect(dd.listarDeudas(db)).toEqual([]);
  });
});
