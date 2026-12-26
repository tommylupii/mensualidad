import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import * as bd from '../src/db';
import { desdePago, tipoDe, totales, usuarioDesdeToken } from '../src/logica';
import { buscarMovimientos } from '../src/mp';

const YO = '111';
const pago = (id: number, extra: object = {}) => ({
  id, date_created: '2026-12-10T12:00:00.000-03:00', transaction_amount: 100, currency_id: 'ARS',
  status: 'approved', operation_type: 'regular_payment', payment_type_id: 'account_money',
  payer_id: 111, collector_id: 222, description: 'x', ...extra,
});

async function nueva() {
  const db = new (await initSqlJs()).Database();
  bd.crearTablas(db);
  return db;
}

describe('clasificación', () => {
  it('reconoce gasto, ingreso y movimientos propios', () => {
    const t = (e: object) => tipoDe(desdePago(pago(1, e)), YO);
    expect(t({})).toBe('gasto');
    expect(t({ operation_type: 'money_transfer', payer_id: 222, collector_id: 111 })).toBe('ingreso');
    expect(t({ operation_type: 'account_fund', collector_id: 111 })).toBe('neutro');
    expect(t({ operation_type: 'partition_transfer' })).toBe('neutro');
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

describe('base de datos', () => {
  it('volver a sincronizar actualiza sin duplicar ni perder la clasificación', async () => {
    const db = await nueva();
    bd.guardar(db, [desdePago(pago(1))]);
    bd.clasificar(db, 'mp:1', 'neutro');
    bd.guardar(db, [desdePago(pago(1, { status: 'refunded' }))]);
    expect(bd.listar(db)).toHaveLength(1);
    expect(bd.listar(db)[0]).toMatchObject({ estado: 'refunded', tipoUsuario: 'neutro' });
  });

  it('exporta sin el token y restaura', async () => {
    const db = await nueva();
    bd.escribir(db, 'token', 'SECRETO');
    bd.guardar(db, [desdePago(pago(1))]);
    const copia = bd.exportar(db);
    expect(copia).not.toContain('SECRETO');
    const otra = await nueva();
    expect(bd.importar(otra, copia)).toBe(1);
    expect(bd.listar(otra)).toEqual(bd.listar(db));
    expect(() => bd.importar(otra, '{}')).toThrow();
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
