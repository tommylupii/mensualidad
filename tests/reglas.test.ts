import initSqlJs, { type Database } from 'sql.js';
import { describe, expect, it } from 'vitest';
import * as bd from '../src/db';
import * as r from '../src/dbreglas';
import { tituloDe, type Movimiento } from '../src/logica';

const YO = '111';
const mov = (id: string, descripcion: string, extra: Partial<Movimiento> = {}): Movimiento => ({
  id, fuente: 'mercadopago', fecha: '2027-01-10T12:00:00.000Z', monto: 500, devuelto: 0, moneda: 'ARS', estado: 'approved',
  operacion: 'regular_payment', medio: '', pagador: YO, cobrador: '222', descripcion, categoria: null, tipoUsuario: null, ...extra,
});
async function nueva(): Promise<Database> {
  const SQL = await initSqlJs();
  const db = new SQL.Database();
  bd.preparar(db);
  return db;
}
const categoria = (db: Database, id: string) => bd.listar(db).find((m) => m.id === id)?.categoria ?? null;

describe('reglas: guardar y consultar', () => {
  it('crea una regla por descripción normalizada y la actualiza sin duplicarla', async () => {
    const db = await nueva();
    expect(r.guardarRegla(db, 'Café  Martínez', { categoria: 'comidas' })).toMatchObject({ clave: 'cafe martinez', categoria: 'comidas', nombre: null });
    r.guardarRegla(db, 'cafe martinez ', { categoria: 'ocio' });
    expect(r.listarReglas(db)).toHaveLength(1);
    expect(r.obtenerRegla(db, 'CAFÉ MARTÍNEZ')).toMatchObject({ categoria: 'ocio', descripcion: 'Café  Martínez' });
  });

  it('guarda solo el nombre, solo la categoría o ambos, y conserva lo que no se toca', async () => {
    const db = await nueva();
    r.guardarRegla(db, 'MERPAGO*NETFLIX 123', { nombre: '  Netflix  ' });
    expect(r.obtenerRegla(db, 'MERPAGO*NETFLIX 123')).toMatchObject({ categoria: null, nombre: 'Netflix' });
    r.guardarRegla(db, 'MERPAGO*NETFLIX 123', { categoria: 'suscripciones' });
    expect(r.obtenerRegla(db, 'MERPAGO*NETFLIX 123')).toMatchObject({ categoria: 'suscripciones', nombre: 'Netflix' });
    r.guardarRegla(db, 'MERPAGO*NETFLIX 123', { nombre: '' });
    expect(r.obtenerRegla(db, 'MERPAGO*NETFLIX 123')).toMatchObject({ categoria: 'suscripciones', nombre: null });
  });

  it('borra la regla cuando se quedan sin categoría y sin nombre', async () => {
    const db = await nueva();
    r.guardarRegla(db, 'Kiosco', { categoria: 'otros' });
    expect(r.guardarRegla(db, 'Kiosco', { categoria: null })).toBeNull();
    expect(r.listarReglas(db)).toEqual([]);
  });

  it('rechaza descripciones vacías, categorías inexistentes y nombres larguísimos', async () => {
    const db = await nueva();
    expect(() => r.guardarRegla(db, '   ', { categoria: 'otros' })).toThrow('no tiene descripción');
    expect(() => r.guardarRegla(db, 'Kiosco', { categoria: 'fantasma' })).toThrow('no existe');
    expect(() => r.guardarRegla(db, 'Kiosco', { nombre: 'x'.repeat(61) })).toThrow('hasta 60');
    expect(r.listarReglas(db)).toEqual([]);
  });

  it('restablece una regla anterior o la borra si no había', async () => {
    const db = await nueva();
    const previa = r.guardarRegla(db, 'Kiosco', { categoria: 'otros', nombre: 'Kiosco 24' });
    r.guardarRegla(db, 'Kiosco', { categoria: 'ocio' });
    r.restablecerRegla(db, 'kiosco', previa);
    expect(r.obtenerRegla(db, 'Kiosco')).toMatchObject({ categoria: 'otros', nombre: 'Kiosco 24' });
    r.restablecerRegla(db, 'kiosco', null);
    expect(r.listarReglas(db)).toEqual([]);
  });
});

describe('reglas: aplicar', () => {
  it('categoriza solo los gastos sin categoría que coinciden y nunca pisa una elección manual', async () => {
    const db = await nueva();
    bd.guardar(db, [
      mov('1', 'Netflix'), mov('2', 'NETFLIX '), mov('3', 'Netflix', { categoria: 'ocio' }),
      mov('4', 'Otro comercio'), mov('5', 'Netflix', { estado: 'pending' }),
      mov('6', 'Netflix', { operacion: 'regular_payment', pagador: '222', cobrador: YO }),
      mov('7', 'Netflix', { tipoUsuario: 'traspaso' }),
    ]);
    r.guardarRegla(db, 'netflix', { categoria: 'suscripciones' });
    expect(bd.aplicarReglas(db, YO).sort()).toEqual(['1', '2']);
    expect(['1', '2', '3', '4', '5', '6', '7'].map((id) => categoria(db, id))).toEqual(['suscripciones', 'suscripciones', 'ocio', null, null, null, null]);
    expect(bd.aplicarReglas(db, YO)).toEqual([]);
  });

  it('puede limitarse a unos movimientos y no hace nada sin reglas de categoría', async () => {
    const db = await nueva();
    bd.guardar(db, [mov('1', 'Netflix'), mov('2', 'Netflix')]);
    expect(bd.aplicarReglas(db, YO)).toEqual([]);
    r.guardarRegla(db, 'Netflix', { nombre: 'Netflix' });
    expect(bd.aplicarReglas(db, YO)).toEqual([]);
    r.guardarRegla(db, 'Netflix', { categoria: 'suscripciones' });
    expect(bd.aplicarReglas(db, YO, new Set(['2']))).toEqual(['2']);
    expect(categoria(db, '1')).toBeNull();
    expect(categoria(db, '2')).toBe('suscripciones');
  });

  it('una categoría borrada deja la regla sin categoría y se elimina si tampoco tenía nombre', async () => {
    const db = await nueva();
    r.guardarRegla(db, 'Kiosco', { categoria: 'otros' });
    r.guardarRegla(db, 'Netflix', { categoria: 'otros', nombre: 'Netflix' });
    bd.borrarCategoria(db, 'otros');
    expect(r.listarReglas(db).map((x) => [x.clave, x.categoria, x.nombre])).toEqual([['netflix', null, 'Netflix']]);
  });
});

describe('reglas: nombre a mostrar', () => {
  it('muestra el nombre de la regla sin tocar la descripción original', async () => {
    const db = await nueva();
    bd.guardar(db, [mov('1', 'MERPAGO*NETFLIX 123'), mov('2', 'Otra cosa'), mov('3', '')]);
    r.guardarRegla(db, 'merpago*netflix 123', { nombre: 'Netflix' });
    const lista = bd.listar(db);
    const uno = lista.find((m) => m.id === '1')!;
    expect(tituloDe(uno)).toBe('Netflix');
    expect(uno.descripcion).toBe('MERPAGO*NETFLIX 123');
    expect(tituloDe(lista.find((m) => m.id === '2')!)).toBe('Otra cosa');
    expect(tituloDe(lista.find((m) => m.id === '3')!)).toBe('Pago');
  });

  it('el nombre no se exporta dentro de los movimientos', async () => {
    const db = await nueva();
    bd.guardar(db, [mov('1', 'Netflix')]);
    r.guardarRegla(db, 'Netflix', { nombre: 'Net' });
    const copia = JSON.parse(bd.exportar(db));
    expect(copia.movimientos[0]).not.toHaveProperty('alias');
    expect(copia.reglas).toEqual([{ clave: 'netflix', descripcion: 'Netflix', categoria: null, nombre: 'Net' }]);
  });
});

describe('reglas: migración y copias', () => {
  it('migra una base de la versión 5 conservando todo y agrega la tabla de reglas', async () => {
    const SQL = await initSqlJs();
    const v5 = new SQL.Database();
    v5.run(`CREATE TABLE movimientos (id TEXT PRIMARY KEY, fuente TEXT, fecha TEXT, monto REAL, devuelto REAL, moneda TEXT,
      estado TEXT, operacion TEXT, medio TEXT, pagador TEXT, cobrador TEXT, descripcion TEXT, categoria TEXT, tipoUsuario TEXT);
      CREATE TABLE config (clave TEXT PRIMARY KEY, valor TEXT);
      CREATE TABLE categorias (id TEXT PRIMARY KEY, nombre TEXT NOT NULL, orden INTEGER NOT NULL);
      CREATE TABLE topes (categoria TEXT PRIMARY KEY, centavos INTEGER NOT NULL CHECK (centavos > 0));
      CREATE TABLE metas (id TEXT PRIMARY KEY, nombre TEXT NOT NULL, centavos INTEGER NOT NULL CHECK (centavos > 0),
        inicio TEXT NOT NULL, fin TEXT NOT NULL, frecuencia TEXT NOT NULL, inflacion REAL);
      CREATE TABLE aportes (id TEXT PRIMARY KEY, meta TEXT NOT NULL, fecha TEXT NOT NULL, centavos INTEGER NOT NULL CHECK (centavos > 0), movimiento TEXT);
      CREATE TABLE descartes (movimiento TEXT PRIMARY KEY);`);
    v5.run("INSERT INTO movimientos VALUES ('1','mercadopago','2027-01-10T12:00:00.000Z',500,0,'ARS','approved','regular_payment','','111','222','Netflix','ocio',NULL)");
    v5.run("INSERT INTO categorias VALUES ('ocio','Ocio',0)");
    v5.run("INSERT INTO config VALUES ('token','SECRETO')");
    v5.run("INSERT INTO config VALUES ('usuario','111')");
    v5.run('PRAGMA user_version = 5');
    const db = new SQL.Database(v5.export());
    expect(bd.preparar(db)).toBe(true);
    expect(bd.listar(db)).toHaveLength(1);
    expect(r.listarReglas(db).map((x) => [x.clave, x.categoria])).toEqual([['netflix', 'ocio']]);
    expect(bd.leer(db, 'token')).toBe('SECRETO');
    r.guardarRegla(db, 'Netflix', { categoria: 'ocio' });
    expect(bd.preparar(new SQL.Database(db.export()))).toBe(false);
  });

  it('exporta y restaura las reglas, sin pisar las existentes y tolerando datos dañados', async () => {
    const origen = await nueva();
    r.guardarRegla(origen, 'Netflix', { categoria: 'suscripciones', nombre: 'Netflix' });
    r.guardarRegla(origen, 'Kiosco', { categoria: 'otros' });
    const copia = bd.exportar(origen);

    const destino = await nueva();
    r.guardarRegla(destino, 'Kiosco', { categoria: 'ocio' });
    bd.importar(destino, copia);
    expect(r.listarReglas(destino).map((x) => [x.clave, x.categoria])).toEqual([['kiosco', 'ocio'], ['netflix', 'suscripciones']]);

    const rara = JSON.stringify({
      app: 'mensualidad', version: 6, movimientos: [],
      reglas: [
        { clave: 'mal', descripcion: 'Otro', categoria: 'otros', nombre: null },
        { clave: 'ok uno', descripcion: 'OK Uno', categoria: 'fantasma', nombre: null },
        { clave: 'ok dos', descripcion: 'OK Dos', categoria: 'fantasma', nombre: 'Dos' },
        { clave: 5, descripcion: 5 }, null, 'texto',
      ],
    });
    const limpia = await nueva();
    bd.importar(limpia, rara);
    expect(r.listarReglas(limpia).map((x) => [x.clave, x.categoria, x.nombre])).toEqual([['ok dos', null, 'Dos']]);
  });

  it('las copias viejas sin reglas se restauran sin errores', async () => {
    const db = await nueva();
    expect(bd.importar(db, JSON.stringify({ app: 'mensualidad', version: 5, movimientos: [] }))).toBe(0);
    expect(r.listarReglas(db)).toEqual([]);
  });
});


describe('reglas: la categoría se recuerda sola', () => {
  it('categorizar recuerda la categoría y la aplica a los iguales sin categoría, nuevos o viejos', async () => {
    const db = await nueva();
    bd.guardar(db, [mov('1', 'Kiosco Sur'), mov('2', 'KIOSCO  sur'), mov('3', 'Kiosco Sur', { categoria: 'ocio' }), mov('4', 'Otro')]);
    const afectados = bd.categorizarYRecordar(db, YO, ['1'], 'comidas');
    expect(afectados).toEqual(['2']);
    expect(categoria(db, '1')).toBe('comidas');
    expect(categoria(db, '2')).toBe('comidas');
    expect(categoria(db, '3')).toBe('ocio');
    expect(categoria(db, '4')).toBeNull();
    expect(r.obtenerRegla(db, 'kiosco sur')?.categoria).toBe('comidas');
    bd.guardar(db, [mov('5', 'Kiosco Sur')]);
    expect(bd.aplicarReglas(db, YO, new Set(['5']))).toEqual(['5']);
  });

  it('cambiar de categoría actualiza la regla y conserva el nombre', async () => {
    const db = await nueva();
    bd.guardar(db, [mov('1', 'Netflix')]);
    r.guardarRegla(db, 'Netflix', { categoria: 'ocio', nombre: 'Peli' });
    bd.categorizarYRecordar(db, YO, ['1'], 'suscripciones');
    expect(r.obtenerRegla(db, 'Netflix')).toMatchObject({ categoria: 'suscripciones', nombre: 'Peli' });
  });

  it('sin descripción categoriza pero no crea regla', async () => {
    const db = await nueva();
    bd.guardar(db, [mov('1', '  ')]);
    bd.categorizarYRecordar(db, YO, ['1'], 'otros');
    expect(categoria(db, '1')).toBe('otros');
    expect(r.listarReglas(db)).toEqual([]);
  });

  it('aprende de lo ya categorizado: gana la categoría más usada y no pisa reglas existentes', async () => {
    const db = await nueva();
    bd.guardar(db, [
      mov('1', 'Bar', { categoria: 'ocio' }), mov('2', 'bar', { categoria: 'comidas' }), mov('3', 'BAR', { categoria: 'comidas' }),
      mov('4', 'Cine', { categoria: 'ocio' }), mov('5', 'Cine', { categoria: 'comidas', fecha: '2027-02-01T12:00:00.000Z' }),
      mov('6', 'Kiosco', { categoria: 'otros' }), mov('7', 'Sueldo', { categoria: 'otros', tipoUsuario: 'ingreso' }),
    ]);
    r.guardarRegla(db, 'Kiosco', { categoria: 'ropa' });
    bd.aprenderReglas(db, YO);
    expect(r.listarReglas(db).map((x) => [x.clave, x.categoria])).toEqual([['bar', 'comidas'], ['cine', 'comidas'], ['kiosco', 'ropa']]);
  });

  it('restaurar una copia sin reglas las aprende de los gastos categorizados', async () => {
    const origen = await nueva();
    bd.guardar(origen, [mov('1', 'Netflix', { categoria: 'suscripciones' })]);
    bd.escribir(origen, 'usuario', YO);
    const copia = JSON.parse(bd.exportar(origen));
    delete copia.reglas;
    const destino = await nueva();
    bd.escribir(destino, 'usuario', YO);
    bd.importar(destino, JSON.stringify(copia));
    expect(r.obtenerRegla(destino, 'Netflix')?.categoria).toBe('suscripciones');
  });
});
