import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { avanceAhorro, periodosDesde, type Ahorro, type Marca } from '../src/ahorros';
import * as bd from '../src/db';
import * as da from '../src/dbahorros';

const d = (a: number, m: number, dia: number) => new Date(a, m - 1, dia, 12);
const plan = (frecuencia: Ahorro['frecuencia'], centavos = 100_000): Ahorro =>
  ({ id: 'h1', nombre: 'Fondo', centavos, frecuencia, inicio: '2027-03-03' });
const marca = (n: number, centavos = 100_000): Marca => ({ id: `k${n}`, ahorro: 'h1', fecha: '2027-03-03', centavos });
const nueva = async () => {
  const SQL = await initSqlJs();
  const db = new SQL.Database();
  bd.preparar(db);
  return db;
};

describe('períodos transcurridos', () => {
  it('por día cuenta el día de inicio y hoy', () => {
    expect(periodosDesde(d(2027, 3, 3), d(2027, 3, 3), 'dia')).toBe(1);
    expect(periodosDesde(d(2027, 3, 3), d(2027, 3, 6), 'dia')).toBe(4);
  });

  it('por semana, las semanas empiezan el lunes', () => {
    expect(periodosDesde(d(2027, 3, 3), d(2027, 3, 7), 'semana')).toBe(1);
    expect(periodosDesde(d(2027, 3, 3), d(2027, 3, 8), 'semana')).toBe(2);
    expect(periodosDesde(d(2027, 3, 3), d(2027, 3, 21), 'semana')).toBe(3);
  });

  it('por mes cuenta cada mes calendario, incluso cruzando de año', () => {
    expect(periodosDesde(d(2027, 3, 31), d(2027, 3, 31), 'mes')).toBe(1);
    expect(periodosDesde(d(2027, 3, 31), d(2027, 4, 1), 'mes')).toBe(2);
    expect(periodosDesde(d(2026, 11, 20), d(2027, 2, 1), 'mes')).toBe(4);
  });

  it('antes del inicio no hay períodos', () => {
    expect(periodosDesde(d(2027, 3, 3), d(2027, 3, 2), 'dia')).toBe(0);
  });
});

describe('avance de un ahorro periódico', () => {
  const inicio = d(2027, 3, 3);

  it('arranca pendiente: falta lo del período de hoy', () => {
    const a = avanceAhorro(plan('dia'), inicio, [], d(2027, 3, 3));
    expect(a).toMatchObject({ periodos: 1, debido: 100_000, ahorrado: 0, falta: 100_000, cuotasFaltan: 1, estado: 'pendiente' });
  });

  it('al marcar el período queda al día', () => {
    const a = avanceAhorro(plan('dia'), inicio, [marca(1)], d(2027, 3, 3));
    expect(a).toMatchObject({ falta: 0, adelanto: 0, estado: 'al_dia' });
  });

  it('lo que no se ahorró se arrastra al período siguiente', () => {
    const a = avanceAhorro(plan('dia'), inicio, [marca(1)], d(2027, 3, 5));
    expect(a).toMatchObject({ periodos: 3, falta: 200_000, cuotasFaltan: 2, estado: 'atrasado' });
  });

  it('ahorrar de más queda como adelanto y cubre los períodos que vienen', () => {
    const marcas = [marca(1), marca(2), marca(3)];
    expect(avanceAhorro(plan('dia'), inicio, marcas, d(2027, 3, 3))).toMatchObject({ adelanto: 200_000, estado: 'al_dia' });
    expect(avanceAhorro(plan('dia'), inicio, marcas, d(2027, 3, 5))).toMatchObject({ adelanto: 0, falta: 0, estado: 'al_dia' });
  });

  it('ignora las marcas de otros ahorros', () => {
    const otra: Marca = { ...marca(9), ahorro: 'otro' };
    expect(avanceAhorro(plan('semana'), inicio, [otra], d(2027, 3, 4)).ahorrado).toBe(0);
  });

  it('un monto que no divide justo no deja centavos de más en las cuotas', () => {
    const a = avanceAhorro(plan('dia', 33_333), inicio, [marca(1, 33_333)], d(2027, 3, 4));
    expect(a).toMatchObject({ falta: 33_333, cuotasFaltan: 1, estado: 'pendiente' });
  });
});

describe('guardado de ahorros periódicos', () => {
  it('crea, marca, deshace, edita y borra', async () => {
    const db = await nueva();
    const p = da.crearAhorro(db, { nombre: '  Fondo ', centavos: 150_000, frecuencia: 'semana' }, d(2027, 3, 3));
    expect(da.listarAhorros(db)).toEqual([{ id: p.id, nombre: 'Fondo', centavos: 150_000, frecuencia: 'semana', inicio: '2027-03-03' }]);
    da.marcarAhorro(db, p.id, '2027-03-03');
    da.marcarAhorro(db, p.id, '2027-03-04');
    expect(da.listarMarcas(db).map((m) => m.centavos)).toEqual([150_000, 150_000]);
    expect(da.deshacerMarca(db, p.id)).toBe(true);
    expect(da.listarMarcas(db)).toHaveLength(1);
    da.actualizarAhorro(db, p.id, { nombre: 'Viaje', centavos: 200_000, frecuencia: 'mes' });
    expect(da.listarAhorros(db)[0]).toMatchObject({ nombre: 'Viaje', centavos: 200_000, frecuencia: 'mes', inicio: '2027-03-03' });
    da.borrarAhorro(db, p.id);
    expect(da.listarAhorros(db)).toEqual([]);
    expect(da.listarMarcas(db)).toEqual([]);
    expect(da.deshacerMarca(db, p.id)).toBe(false);
  });

  it('rechaza datos inválidos', async () => {
    const db = await nueva();
    const ok = { nombre: 'Fondo', centavos: 1000, frecuencia: 'dia' as const };
    expect(() => da.crearAhorro(db, { ...ok, nombre: ' ' }, d(2027, 3, 3))).toThrow('nombre');
    expect(() => da.crearAhorro(db, { ...ok, centavos: 0 }, d(2027, 3, 3))).toThrow('mayor que cero');
    expect(() => da.crearAhorro(db, { ...ok, frecuencia: 'año' as never }, d(2027, 3, 3))).toThrow('cada cuánto');
    expect(() => da.marcarAhorro(db, 'no-existe', '2027-03-03')).toThrow('no existe');
    expect(() => da.actualizarAhorro(db, 'no-existe', ok)).toThrow('no existe');
  });

  it('una base de la versión 10 migra y conserva todo', async () => {
    const SQL = await initSqlJs();
    const v10 = new SQL.Database();
    bd.preparar(v10);
    v10.run('DROP TABLE ahorros');
    v10.run('DROP TABLE ahorro_marcas');
    v10.run('PRAGMA user_version = 10');
    const db = new SQL.Database(v10.export());
    expect(bd.preparar(db)).toBe(true);
    expect(da.listarAhorros(db)).toEqual([]);
    da.crearAhorro(db, { nombre: 'Fondo', centavos: 1000, frecuencia: 'dia' }, d(2027, 3, 3));
    expect(bd.preparar(new SQL.Database(db.export()))).toBe(false);
  });

  it('exporta y restaura, y una copia vieja o dañada no los rompe', async () => {
    const origen = await nueva();
    const p = da.crearAhorro(origen, { nombre: 'Fondo', centavos: 1000, frecuencia: 'dia' }, d(2027, 3, 3));
    da.marcarAhorro(origen, p.id, '2027-03-03');
    const copia = bd.exportar(origen);
    expect(JSON.parse(copia).ahorros).toHaveLength(1);
    expect(JSON.parse(copia).ahorroMarcas).toHaveLength(1);

    const destino = await nueva();
    bd.importar(destino, copia);
    expect(da.listarAhorros(destino)).toEqual(da.listarAhorros(origen));
    expect(da.listarMarcas(destino)).toEqual(da.listarMarcas(origen));
    bd.importar(destino, copia);
    expect(da.listarMarcas(destino)).toHaveLength(1);

    const vieja = JSON.parse(copia);
    delete vieja.ahorros;
    delete vieja.ahorroMarcas;
    const limpia = await nueva();
    bd.importar(limpia, JSON.stringify(vieja));
    expect(da.listarAhorros(limpia)).toEqual([]);

    const rota = JSON.parse(copia);
    rota.ahorros = [{ id: 'x', nombre: '', centavos: -1, frecuencia: 'dia', inicio: 'mal' }, 7, null, ...rota.ahorros];
    rota.ahorroMarcas = [{ id: 'y', ahorro: 'no', fecha: '2027-03-03', centavos: 5 }, { id: 'z', ahorro: p.id, fecha: 'mal', centavos: 5 }, 3];
    const sana = await nueva();
    bd.importar(sana, JSON.stringify(rota));
    expect(da.listarAhorros(sana)).toHaveLength(1);
    expect(da.listarMarcas(sana)).toEqual([]);
  });
});
