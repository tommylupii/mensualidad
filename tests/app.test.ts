import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import * as bd from '../src/db';
import {
  agruparPorDia, avancePresupuesto, barras, montoACentavos, claveDescripcion, desdePago, etiquetaOperacion, gastosDe, iguales, inicioPeriodo,
  gastoMesYMesPrevio, porCategoria, siguientePendiente, sumarPeriodo, tipoDe, tituloDe, totalEntre, totales, usuarioDesdeToken,
} from '../src/logica';
import { buscarMovimientos } from '../src/mp';

const YO = '111';
const pago = (id: number, extra: object = {}) => ({
  id, date_created: '2026-12-10T12:00:00.000-03:00', transaction_amount: 100, currency_id: 'ARS',
  status: 'approved', operation_type: 'regular_payment', payment_type_id: 'account_money',
  payer_id: 111, collector_id: 222, description: 'x', ...extra,
});
const local = (a: number, m: number, d: number, h = 12) => new Date(a, m - 1, d, h).toISOString();

async function nueva() {
  const db = new (await initSqlJs()).Database();
  bd.preparar(db);
  return db;
}

describe('clasificación', () => {
  it('reconoce gasto, ingreso y traspaso', () => {
    const t = (e: object) => tipoDe(desdePago(pago(1, e)), YO);
    expect(t({})).toBe('gasto');
    expect(t({ operation_type: 'money_transfer', payer_id: 222, collector_id: 111 })).toBe('ingreso');
    expect(t({ operation_type: 'account_fund', collector_id: 111 })).toBe('traspaso');
    expect(t({ operation_type: 'partition_transfer' })).toBe('traspaso');
  });

  it('suma solo aprobados, resta devoluciones y no acumula error', () => {
    const movs = [
      desdePago(pago(1, { transaction_amount: 0.1 })),
      desdePago(pago(2, { transaction_amount: 0.2 })),
      desdePago(pago(3, { status: 'rejected' })),
      desdePago(pago(4, { transaction_amount_refunded: 40 })),
    ];
    expect(totales(movs, YO).get('ARS')).toEqual({ ingresos: 0, gastos: 60.3, ahorro: -60.3 });
  });

  it('saca el usuario del token', () => {
    expect(usuarioDesdeToken('APP_USR-123-121712-abc-111')).toBe('111');
    expect(usuarioDesdeToken('otra-cosa')).toBe('');
  });
});

describe('períodos y gráficos', () => {
  it('la semana empieza el lunes, también al cruzar de año', () => {
    expect(inicioPeriodo('semana', new Date(2026, 0, 1, 15))).toEqual(new Date(2025, 11, 29));
    expect(inicioPeriodo('semana', new Date(2025, 11, 28, 23))).toEqual(new Date(2025, 11, 22));
    expect(sumarPeriodo('semana', new Date(2025, 11, 29), 1)).toEqual(new Date(2026, 0, 5));
    expect(sumarPeriodo('mes', new Date(2026, 0, 1), -1)).toEqual(new Date(2025, 11, 1));
  });

  const movs = [
    desdePago(pago(1, { date_created: local(2025, 12, 29), transaction_amount: 100 })),
    desdePago(pago(2, { date_created: local(2026, 1, 1), transaction_amount: 50.5 })),
    desdePago(pago(3, { date_created: local(2026, 1, 4, 23), transaction_amount: 10 })),
    desdePago(pago(4, { date_created: local(2026, 1, 5, 0), transaction_amount: 999 })),
    desdePago(pago(5, { date_created: local(2026, 1, 2), transaction_amount: 7, currency_id: 'USD' })),
    desdePago(pago(6, { date_created: local(2026, 1, 2), status: 'rejected', transaction_amount: 5000 })),
    desdePago(pago(7, { date_created: local(2026, 1, 2), operation_type: 'account_fund', collector_id: 111 })),
  ];
  movs[1].categoria = 'comidas';
  movs[2].categoria = 'comidas';

  it('semana que cruza el año: 7 barras, mismo total que el resumen', () => {
    const gastos = gastosDe(movs, YO, 'ARS');
    const inicio = new Date(2025, 11, 29);
    const serie = barras(gastos, 'semana', inicio);
    expect(serie).toHaveLength(7);
    expect(serie.map((b) => b.total)).toEqual([100, 0, 0, 50.5, 0, 0, 10]);
    expect(totalEntre(gastos, inicio, sumarPeriodo('semana', inicio, 1))).toBe(160.5);
  });

  it('año con 12 barras y mes con los días del mes', () => {
    const gastos = gastosDe(movs, YO, 'ARS');
    expect(barras(gastos, 'anio', new Date(2026, 0, 1))).toHaveLength(12);
    expect(barras(gastos, 'mes', new Date(2026, 1, 1))).toHaveLength(28);
    expect(barras(gastos, 'anio', new Date(2026, 0, 1))[0].total).toBe(1059.5);
  });

  it('por categoría ordena de mayor a menor y no mezcla monedas ni traspasos', () => {
    const cats = porCategoria(gastosDe(movs, YO, 'ARS'), new Date(2025, 11, 29), new Date(2026, 0, 5));
    expect(cats).toEqual([{ categoria: null, total: 100 }, { categoria: 'comidas', total: 60.5 }]);
    expect(gastosDe(movs, YO, 'USD')).toHaveLength(1);
  });
});

describe('base de datos', () => {
  it('volver a sincronizar no pierde tipo ni categoría', async () => {
    const db = await nueva();
    bd.guardar(db, [desdePago(pago(1))]);
    bd.clasificar(db, 'mp:1', 'traspaso');
    bd.categorizar(db, 'mp:1', 'ocio');
    bd.guardar(db, [desdePago(pago(1, { status: 'refunded' }))]);
    expect(bd.listar(db)).toHaveLength(1);
    expect(bd.listar(db)[0]).toMatchObject({ estado: 'refunded', tipoUsuario: 'traspaso', categoria: 'ocio' });
  });

  it('migra una base vieja sin perder datos', async () => {
    const SQL = await initSqlJs();
    const vieja = new SQL.Database();
    vieja.run(`CREATE TABLE movimientos (
      id TEXT PRIMARY KEY, fuente TEXT, fecha TEXT, monto REAL, devuelto REAL, moneda TEXT,
      estado TEXT, operacion TEXT, medio TEXT, pagador TEXT, cobrador TEXT, descripcion TEXT,
      tipoUsuario TEXT);
      CREATE TABLE config (clave TEXT PRIMARY KEY, valor TEXT);`);
    vieja.run("INSERT INTO movimientos VALUES ('mp:9','mercadopago','2026-12-01T10:00:00Z',5,0,'ARS','approved','regular_payment','account_money','111','222','café','neutro')");
    vieja.run("INSERT INTO config VALUES ('token','SECRETO')");
    const restaurada = new SQL.Database(vieja.export());
    expect(bd.preparar(restaurada)).toBe(true);
    expect(bd.listar(restaurada)[0]).toMatchObject({ id: 'mp:9', tipoUsuario: 'traspaso', categoria: null });
    expect(bd.leer(restaurada, 'token')).toBe('SECRETO');
    expect(bd.listarCategorias(restaurada).length).toBeGreaterThan(5);
    expect(bd.preparar(restaurada)).toBe(false);
    expect(bd.preparar(new SQL.Database(restaurada.export()))).toBe(false);
  });

  it('crea, renombra y borra categorías', async () => {
    const db = await nueva();
    const c = bd.crearCategoria(db, '  Mascotas ');
    expect(c.nombre).toBe('Mascotas');
    expect(() => bd.crearCategoria(db, 'mascotas')).toThrow('Ya existe');
    expect(() => bd.crearCategoria(db, '   ')).toThrow();
    bd.renombrarCategoria(db, c.id, 'Perro');
    bd.guardar(db, [desdePago(pago(1))]);
    bd.categorizar(db, 'mp:1', c.id);
    bd.borrarCategoria(db, c.id);
    expect(bd.listarCategorias(db).some((x) => x.id === c.id)).toBe(false);
    expect(bd.listar(db)[0].categoria).toBeNull();
  });

  it('lista las categorías por nombre, sin distinguir tildes ni mayúsculas', async () => {
    const db = await nueva();
    for (const id of bd.listarCategorias(db).map((c) => c.id)) bd.borrarCategoria(db, id);
    for (const nombre of ['zapatos', 'Árboles', 'banco', 'Ñandú', 'ocio']) bd.crearCategoria(db, nombre);
    expect(bd.listarCategorias(db).map((c) => c.nombre)).toEqual(['Árboles', 'banco', 'Ñandú', 'ocio', 'zapatos']);
  });

  it('exporta sin el token, con categorías, y restaura', async () => {
    const db = await nueva();
    bd.escribir(db, 'token', 'SECRETO');
    const c = bd.crearCategoria(db, 'Mascotas');
    bd.guardar(db, [desdePago(pago(1))]);
    bd.categorizar(db, 'mp:1', c.id);
    const copia = bd.exportar(db);
    expect(copia).not.toContain('SECRETO');
    const otra = await nueva();
    expect(bd.importar(otra, copia)).toBe(1);
    expect(bd.listar(otra)).toEqual(bd.listar(db));
    expect(bd.listarCategorias(otra).some((x) => x.nombre === 'Mascotas')).toBe(true);
    expect(() => bd.importar(otra, '{}')).toThrow();
  });

  it('restaura una copia vieja (versión 1)', async () => {
    const db = await nueva();
    const vieja = JSON.stringify({ app: 'mensualidad', version: 1, movimientos: [{
      id: 'mp:5', fuente: 'mercadopago', fecha: '2026-12-02T10:00:00Z', monto: 20, devuelto: 0, moneda: 'ARS',
      estado: 'approved', operacion: 'regular_payment', medio: 'account_money', pagador: '111',
      cobrador: '222', descripcion: 'viejo', tipoUsuario: 'neutro' }] });
    expect(bd.importar(db, vieja)).toBe(1);
    expect(bd.listar(db)[0]).toMatchObject({ id: 'mp:5', tipoUsuario: 'traspaso', categoria: null });
    expect(() => bd.importar(db, JSON.stringify({ app: 'mensualidad', movimientos: [{ id: 1 }] }))).toThrow('dañada');
  });
});

describe('sincronización', () => {
  it('pagina y une sin repetir', async () => {
    const todos = Array.from({ length: 58 }, (_, i) => pago(i + 1));
    let pedidos = 0;
    const falso = (async (url: string) => {
      pedidos++;
      const o = Number(new URL(url).searchParams.get('offset'));
      return new Response(JSON.stringify({ results: todos.slice(o, o + 50), paging: { total: 58 } }));
    }) as typeof fetch;
    expect(await buscarMovimientos('t', YO, new Date(0), new Date(), falso)).toHaveLength(58);
    expect(pedidos).toBe(6);
  });

  it('muestra el error de Mercado Pago', async () => {
    const falso = (async () => new Response('{"message":"invalid token"}', { status: 401 })) as typeof fetch;
    await expect(buscarMovimientos('t', YO, new Date(0), new Date(), falso)).rejects.toThrow('401: invalid token');
  });
});

describe('categorizar en lote', () => {
  const mov = (id: number, extra: object = {}) => desdePago(pago(id, extra));
  const dia = (n: number) => ({ date_created: local(2026, 12, n) });

  it('la clave ignora mayúsculas, tildes y espacios', () => {
    expect(claveDescripcion('  Supermercado   DÍA ')).toBe(claveDescripcion('supermercado dia'));
    expect(claveDescripcion('   ')).toBe('');
  });

  it('muestra un título legible cuando no hay descripción', () => {
    expect(tituloDe(mov(1, { description: '' , operation_type: 'money_transfer' }))).toBe('Transferencia');
    expect(tituloDe(mov(2, { description: 'Kiosco' }))).toBe('Kiosco');
    expect(etiquetaOperacion('algo_nuevo')).toBe('Movimiento');
  });

  it('los iguales son solo gastos pendientes con la misma descripción', () => {
    const movs = [
      mov(1, { description: 'Café Martínez' }),
      mov(2, { description: 'cafe martinez' }),
      mov(3, { description: 'Café Martínez', payer_id: 222, collector_id: 111 }),
      mov(4, { description: 'Café Martínez', status: 'rejected' }),
      mov(5, { description: 'Café Martínez' }),
      mov(6, { description: 'Otro' }),
    ];
    movs[4].categoria = 'ocio';
    expect(iguales(movs, YO, movs[0]).map((m) => m.id)).toEqual(['mp:2']);
  });

  it('sin descripción nunca se agrupa', () => {
    const movs = [mov(1, { description: '' }), mov(2, { description: '' }), mov(3, { description: '  ' })];
    expect(iguales(movs, YO, movs[0])).toEqual([]);
  });

  it('el siguiente es el de la descripción más repetida y respeta los omitidos', () => {
    const movs = [
      mov(1, { description: 'Raro', ...dia(20) }),
      mov(2, { description: 'Día', ...dia(10) }),
      mov(3, { description: 'día', ...dia(11) }),
      mov(4, { description: 'Kiosco', ...dia(25) }),
    ];
    expect(siguientePendiente(movs, YO, new Set())?.id).toBe('mp:3');
    expect(siguientePendiente(movs, YO, new Set(['mp:3', 'mp:2']))?.id).toBe('mp:4');
    expect(siguientePendiente(movs, YO, new Set(movs.map((m) => m.id)))).toBeNull();
  });

  it('agrupa por día de más nuevo a más viejo', () => {
    const grupos = agruparPorDia([mov(1, dia(3)), mov(2, dia(5)), mov(3, dia(3))]);
    expect(grupos.map((g) => g.movimientos.length)).toEqual([1, 2]);
    expect(grupos[0].dia).toEqual(new Date(2026, 11, 5));
  });

  it('aplicar en lote toca solo los ids pedidos y se puede deshacer', async () => {
    const db = await nueva();
    bd.guardar(db, [mov(1, { description: 'Día' }), mov(2, { description: 'Día' }),
      mov(3, { description: 'Día', payer_id: 222, collector_id: 111 })]);
    const pendientesDia = iguales(bd.listar(db), YO, bd.listar(db).find((m) => m.id === 'mp:1')!).map((m) => m.id);
    expect(pendientesDia).toEqual(['mp:2']);
    bd.categorizarVarios(db, ['mp:1', ...pendientesDia], 'supermercado');
    const porId = (id: string) => bd.listar(db).find((m) => m.id === id)!;
    expect([porId('mp:1').categoria, porId('mp:2').categoria, porId('mp:3').categoria]).toEqual(['supermercado', 'supermercado', null]);
    bd.categorizarVarios(db, ['mp:1', 'mp:2'], null);
    expect(bd.listar(db).every((m) => m.categoria === null)).toBe(true);
    bd.clasificar(db, 'mp:1', 'traspaso');
    bd.clasificar(db, 'mp:1', null);
    expect(porId('mp:1').tipoUsuario).toBeNull();
  });
});

describe('resumen del mes', () => {
  const g = (y: number, m: number, d: number, monto: number) => ({ t: new Date(y, m - 1, d, 12).getTime(), centavos: monto * 100, categoria: null });
  const gastos = [g(2026, 11, 3, 100), g(2026, 11, 20, 500), g(2026, 12, 2, 40), g(2026, 12, 20, 60)];

  it('compara contra el mismo tramo del mes anterior', () => {
    expect(gastoMesYMesPrevio(gastos, new Date(2026, 11, 10, 9))).toEqual({ actual: 100, previo: 100 });
    expect(gastoMesYMesPrevio(gastos, new Date(2026, 11, 25, 9))).toEqual({ actual: 100, previo: 600 });
  });

  it('si el mes anterior es más corto, usa el mes anterior completo', () => {
    const marzo = [g(2026, 2, 27, 80), g(2026, 3, 31, 5)];
    expect(gastoMesYMesPrevio(marzo, new Date(2026, 2, 31, 9))).toEqual({ actual: 5, previo: 80 });
  });

  it('cruza el año', () => {
    const enero = [g(2025, 12, 10, 70), g(2026, 1, 5, 20)];
    expect(gastoMesYMesPrevio(enero, new Date(2026, 0, 15, 9))).toEqual({ actual: 20, previo: 70 });
  });
});

describe('presupuesto por categoría', () => {
  const gasto = (dia: number, categoria: string | null, pesos: number) =>
    ({ t: new Date(2026, 11, dia, 12).getTime(), centavos: Math.round(pesos * 100), categoria });
  const desde = new Date(2026, 11, 1);
  const hasta = new Date(2027, 0, 1);

  it('calcula lo gastado, lo que queda y el estado de cada tope', () => {
    const topes = new Map([['a', 100000], ['b', 100000], ['c', 100000], ['d', 100000]]);
    const gastos = [gasto(2, 'a', 500), gasto(3, 'b', 800), gasto(4, 'c', 1000.01), gasto(5, 'c', 500)];
    const { filas } = avancePresupuesto(gastos, topes, desde, hasta);
    const por = Object.fromEntries(filas.map((f) => [f.categoria, f]));
    expect(por.a).toMatchObject({ gastado: 500, tope: 1000, restante: 500, estado: 'ok' });
    expect(por.b).toMatchObject({ gastado: 800, estado: 'cerca' });
    expect(por.c).toMatchObject({ gastado: 1500.01, estado: 'pasado' });
    expect(por.c.restante).toBeCloseTo(-500.01);
    expect(por.d).toMatchObject({ gastado: 0, porcentaje: 0, estado: 'ok' });
    expect(filas.map((f) => f.categoria)).toEqual(['c', 'b', 'a', 'd']);
  });

  it('llegar justo al tope no es pasarse, y sí es estar cerca', () => {
    const { filas } = avancePresupuesto([gasto(2, 'a', 1000)], new Map([['a', 100000]]), desde, hasta);
    expect(filas[0]).toMatchObject({ estado: 'cerca', restante: 0, porcentaje: 100 });
  });

  it('solo cuenta el período pedido y junta aparte los gastos sin categoría', () => {
    const gastos = [
      gasto(2, 'a', 100), gasto(3, null, 70), gasto(4, null, 30),
      { t: new Date(2026, 10, 30, 23).getTime(), centavos: 99900, categoria: 'a' },
      { t: new Date(2027, 0, 1, 0).getTime(), centavos: 99900, categoria: 'a' },
    ];
    const r = avancePresupuesto(gastos, new Map([['a', 100000]]), desde, hasta);
    expect(r.filas[0].gastado).toBe(100);
    expect(r.sinCategoria).toBe(100);
  });

  it('ignora los topes que no son positivos y no falla sin topes', () => {
    expect(avancePresupuesto([gasto(2, 'a', 5)], new Map([['a', 0]]), desde, hasta).filas).toEqual([]);
    expect(avancePresupuesto([], new Map(), desde, hasta)).toEqual({ filas: [], sinCategoria: 0 });
  });
});

describe('montoACentavos', () => {
  it('entiende los formatos con los que se escribe una plata', () => {
    expect(montoACentavos('50000')).toBe(5000000);
    expect(montoACentavos('50.000')).toBe(5000000);
    expect(montoACentavos('$ 1.234.567,89')).toBe(123456789);
    expect(montoACentavos('1500,5')).toBe(150050);
    expect(montoACentavos('1500.50')).toBe(150050);
  });

  it('rechaza lo vacío, lo cero, lo negativo y lo que no es un número', () => {
    for (const malo of ['', '   ', '0', '0,00', '-5', 'abc', '1,2,3', '10,555', '1e5']) {
      expect(montoACentavos(malo), malo).toBeNull();
    }
  });
});

describe('topes del presupuesto en la base', () => {
  it('migra una base de la versión anterior sin perder categorías ni movimientos', async () => {
    const SQL = await initSqlJs();
    const v2 = await nueva();
    v2.run('DROP TABLE topes');
    v2.run('PRAGMA user_version = 2');
    bd.guardar(v2, [desdePago(pago(1))]);
    bd.categorizar(v2, 'mp:1', 'ocio');
    const restaurada = new SQL.Database(v2.export());
    expect(bd.preparar(restaurada)).toBe(true);
    expect(bd.listarTopes(restaurada).size).toBe(0);
    expect(bd.listar(restaurada)[0]).toMatchObject({ id: 'mp:1', categoria: 'ocio' });
    bd.fijarTope(restaurada, 'ocio', 250000);
    expect(bd.preparar(new SQL.Database(restaurada.export()))).toBe(false);
  });

  it('fija, cambia y quita un tope, y rechaza los inválidos', async () => {
    const db = await nueva();
    bd.fijarTope(db, 'ocio', 100000);
    bd.fijarTope(db, 'ocio', 120050);
    expect(bd.listarTopes(db).get('ocio')).toBe(120050);
    expect(() => bd.fijarTope(db, 'ocio', 0)).toThrow();
    expect(() => bd.fijarTope(db, 'ocio', -5)).toThrow();
    expect(() => bd.fijarTope(db, 'ocio', 10.5)).toThrow();
    expect(() => bd.fijarTope(db, 'no-existe', 100)).toThrow('no existe');
    bd.fijarTope(db, 'ocio', null);
    expect(bd.listarTopes(db).size).toBe(0);
  });

  it('borrar una categoría borra su tope', async () => {
    const db = await nueva();
    const c = bd.crearCategoria(db, 'Mascotas');
    bd.fijarTope(db, c.id, 5000);
    bd.fijarTope(db, 'ocio', 7000);
    bd.borrarCategoria(db, c.id);
    expect([...bd.listarTopes(db)]).toEqual([['ocio', 7000]]);
  });

  it('exporta y restaura los topes, y acepta copias que no los traen', async () => {
    const origen = await nueva();
    const c = bd.crearCategoria(origen, 'Mascotas');
    bd.fijarTope(origen, c.id, 5000);
    bd.fijarTope(origen, 'ocio', 7000);
    const copia = bd.exportar(origen);
    expect(JSON.parse(copia).version).toBe(10);
    expect(copia).not.toMatch(/token/i);

    const destino = await nueva();
    bd.importar(destino, copia);
    expect(Object.fromEntries(bd.listarTopes(destino))).toEqual({ [c.id]: 5000, ocio: 7000 });

    const sinTopes = JSON.stringify({ app: 'mensualidad', version: 2, categorias: [], movimientos: [] });
    expect(bd.importar(await nueva(), sinTopes)).toBe(0);

    const mala = JSON.stringify({ app: 'mensualidad', version: 3, movimientos: [], topes: [
      { categoria: 'fantasma', centavos: 100 }, { categoria: 'ocio', centavos: -1 }, { categoria: 'ocio', centavos: 'x' }, null] });
    const limpia = await nueva();
    bd.importar(limpia, mala);
    expect(bd.listarTopes(limpia).size).toBe(0);
  });
});
