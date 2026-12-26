import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import * as bd from '../src/db';
import * as m from '../src/dbmetas';
import { parseFecha } from '../src/metas';

const HOY = new Date(2027, 0, 10, 15);
const datos = (extra: Partial<m.DatosMeta> = {}): m.DatosMeta => ({
  nombre: 'Viaje', centavos: 100000, fin: '2027-07-10', frecuencia: 'semana', inflacion: null, ...extra,
});

async function nueva() {
  const db = new (await initSqlJs()).Database();
  bd.preparar(db);
  return db;
}

describe('metas en la base', () => {
  it('migra una base de la versión anterior sin perder nada y crea las tablas nuevas', async () => {
    const SQL = await initSqlJs();
    const v3 = await nueva();
    v3.run('DROP TABLE metas');
    v3.run('DROP TABLE aportes');
    v3.run('PRAGMA user_version = 3');
    bd.fijarTope(v3, 'ocio', 7000);
    bd.escribir(v3, 'token', 'SECRETO');
    const restaurada = new SQL.Database(v3.export());
    expect(bd.preparar(restaurada)).toBe(true);
    expect(m.listarMetas(restaurada)).toEqual([]);
    expect(m.listarAportes(restaurada)).toEqual([]);
    expect(bd.listarTopes(restaurada).get('ocio')).toBe(7000);
    expect(bd.leer(restaurada, 'token')).toBe('SECRETO');
    m.crearMeta(restaurada, datos(), HOY);
    expect(bd.preparar(new SQL.Database(restaurada.export()))).toBe(false);
  });

  it('crea una meta con el día de hoy como inicio y la guarda normalizada', async () => {
    const db = await nueva();
    const meta = m.crearMeta(db, datos({ nombre: '  Viaje a la costa  ', inflacion: 2.5 }), HOY);
    expect(meta).toMatchObject({ nombre: 'Viaje a la costa', inicio: '2027-01-10', fin: '2027-07-10', inflacion: 2.5, frecuencia: 'semana' });
    expect(m.listarMetas(db)).toEqual([meta]);
    expect(m.crearMeta(db, datos({ inflacion: 0 }), HOY).inflacion).toBeNull();
  });

  it('rechaza datos inválidos y no guarda nada', async () => {
    const db = await nueva();
    const malos: [Partial<m.DatosMeta>, string][] = [
      [{ nombre: '   ' }, 'nombre'], [{ centavos: 0 }, 'monto'], [{ centavos: -5 }, 'monto'], [{ centavos: 10.5 }, 'monto'],
      [{ fin: '' }, 'fecha'], [{ fin: '2027-02-30' }, 'fecha'], [{ fin: '2027-01-10' }, 'posterior'], [{ fin: '2026-12-01' }, 'posterior'],
      [{ frecuencia: 'año' as never }, 'cada cuánto'], [{ inflacion: 150 }, 'inflación'], [{ inflacion: -1 }, 'inflación'], [{ inflacion: NaN }, 'inflación'],
    ];
    for (const [extra, texto] of malos) expect(() => m.crearMeta(db, datos(extra), HOY), String(Object.values(extra))).toThrow(texto);
    expect(m.listarMetas(db)).toEqual([]);
  });

  it('edita una meta, incluso para extender el plazo, sin tocar su inicio', async () => {
    const db = await nueva();
    const meta = m.crearMeta(db, datos(), HOY);
    m.actualizarMeta(db, meta.id, datos({ nombre: 'Viaje largo', fin: '2027-12-31', centavos: 250000 }));
    expect(m.listarMetas(db)[0]).toMatchObject({ nombre: 'Viaje largo', fin: '2027-12-31', centavos: 250000, inicio: '2027-01-10' });
    expect(() => m.actualizarMeta(db, meta.id, datos({ fin: '2027-01-10' }))).toThrow('posterior');
    expect(() => m.actualizarMeta(db, 'no-existe', datos())).toThrow('no existe');
  });

  it('ordena las metas por fecha límite y luego por nombre', async () => {
    const db = await nueva();
    m.crearMeta(db, datos({ nombre: 'Zeta', fin: '2027-03-01' }), HOY);
    m.crearMeta(db, datos({ nombre: 'Beta', fin: '2027-09-01' }), HOY);
    m.crearMeta(db, datos({ nombre: 'alfa', fin: '2027-09-01' }), HOY);
    expect(m.listarMetas(db).map((x) => x.nombre)).toEqual(['Zeta', 'alfa', 'Beta']);
  });

  it('registra, ordena y borra aportes, y valida lo que entra', async () => {
    const db = await nueva();
    const meta = m.crearMeta(db, datos(), HOY);
    const a1 = m.registrarAporte(db, meta.id, 5000, '2027-01-11');
    m.registrarAporte(db, meta.id, 2500, '2027-01-20');
    expect(m.listarAportes(db).map((a) => a.centavos)).toEqual([2500, 5000]);
    expect(() => m.registrarAporte(db, meta.id, 0, '2027-01-11')).toThrow('mayor que cero');
    expect(() => m.registrarAporte(db, meta.id, 1.5, '2027-01-11')).toThrow();
    expect(() => m.registrarAporte(db, meta.id, 100, '11/01/2027')).toThrow('fecha');
    expect(() => m.registrarAporte(db, 'fantasma', 100, '2027-01-11')).toThrow('no existe');
    m.borrarAporte(db, a1.id);
    expect(m.listarAportes(db).map((a) => a.centavos)).toEqual([2500]);
  });

  it('al borrar una meta se borran sus aportes y no los de otras', async () => {
    const db = await nueva();
    const a = m.crearMeta(db, datos({ nombre: 'A' }), HOY);
    const b = m.crearMeta(db, datos({ nombre: 'B' }), HOY);
    m.registrarAporte(db, a.id, 100, '2027-01-11');
    m.registrarAporte(db, b.id, 200, '2027-01-11');
    m.borrarMeta(db, a.id);
    expect(m.listarMetas(db).map((x) => x.id)).toEqual([b.id]);
    expect(m.listarAportes(db).map((x) => x.centavos)).toEqual([200]);
  });
});

describe('metas en las copias', () => {
  it('exporta y restaura metas y aportes, sin token', async () => {
    const origen = await nueva();
    bd.escribir(origen, 'token', 'SECRETO');
    const meta = m.crearMeta(origen, datos({ inflacion: 3 }), HOY);
    m.registrarAporte(origen, meta.id, 4000, '2027-01-12');
    const copia = bd.exportar(origen);
    expect(JSON.parse(copia).version).toBe(4);
    expect(copia).not.toContain('SECRETO');

    const destino = await nueva();
    bd.importar(destino, copia);
    expect(m.listarMetas(destino)).toEqual([meta]);
    expect(m.listarAportes(destino)).toEqual([expect.objectContaining({ meta: meta.id, centavos: 4000, fecha: '2027-01-12' })]);
    bd.importar(destino, copia);
    expect(m.listarMetas(destino)).toHaveLength(1);
    expect(m.listarAportes(destino)).toHaveLength(1);
  });

  it('acepta copias viejas sin metas', async () => {
    const db = await nueva();
    const vieja = JSON.stringify({ app: 'mensualidad', version: 3, categorias: [], topes: [], movimientos: [] });
    expect(bd.importar(db, vieja)).toBe(0);
    expect(m.listarMetas(db)).toEqual([]);
  });

  it('ignora lo dañado de una copia y se queda con lo válido', async () => {
    const db = await nueva();
    const buena = { id: 'mbuena', nombre: 'Buena', centavos: 1000, inicio: '2027-01-01', fin: '2027-06-01', frecuencia: 'mes', inflacion: null };
    const copia = JSON.stringify({
      app: 'mensualidad', version: 4, movimientos: [],
      metas: [buena, null, { ...buena, id: 'm2', centavos: -4 }, { ...buena, id: 'm3', fin: 'x' }, { ...buena, id: 'm4', inicio: 'mal' }, { ...buena, id: 'm5', frecuencia: 'año' }, { ...buena, id: 5 }],
      aportes: [
        { id: 'a1', meta: 'mbuena', fecha: '2027-01-05', centavos: 500 }, { id: 'a2', meta: 'fantasma', fecha: '2027-01-05', centavos: 500 },
        { id: 'a3', meta: 'mbuena', fecha: 'ayer', centavos: 500 }, { id: 'a4', meta: 'mbuena', fecha: '2027-01-05', centavos: 0 }, null, { id: 'a5', meta: 'mbuena', fecha: '2027-01-05', centavos: 'x' },
      ],
    });
    bd.importar(db, copia);
    expect(m.listarMetas(db).map((x) => x.id)).toEqual(['mbuena']);
    expect(m.listarAportes(db).map((x) => x.id)).toEqual(['a1']);
    expect(parseFecha(m.listarMetas(db)[0].inicio)).not.toBeNull();
  });
});
