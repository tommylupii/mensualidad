import { afterEach, describe, expect, it } from 'vitest';
import {
  esCargaBancaria, gastosDe, ingresosDe, preferencias, tipoDe, totales, type Movimiento,
} from '../src/logica';

const YO = '111';
const carga = (extra: Partial<Movimiento> = {}): Movimiento => ({
  id: 'c1', fuente: 'mercadopago', fecha: '2027-03-10T12:00:00.000Z', monto: 1_300_000, devuelto: 0, moneda: 'ARS', estado: 'approved',
  operacion: 'account_fund', medio: '', pagador: YO, cobrador: YO, descripcion: 'Bank Transfer', categoria: null, tipoUsuario: null, ...extra,
});

afterEach(() => { preferencias.cargasBancariasIngreso = true; });

describe('transferencias bancarias que cargan saldo', () => {
  it('reconoce la descripción Bank Transfer con cualquier formato', () => {
    for (const d of ['Bank Transfer', 'bank transfer', ' BANK_TRANSFER ', 'bank-transfer']) expect(esCargaBancaria(carga({ descripcion: d }))).toBe(true);
    for (const d of ['', 'Carga de saldo', 'Bank Transfer Fee', 'Transferencia']) expect(esCargaBancaria(carga({ descripcion: d }))).toBe(false);
    expect(esCargaBancaria(carga({ operacion: 'money_transfer' }))).toBe(false);
  });

  it('por defecto cuenta como ingreso', () => {
    expect(tipoDe(carga(), YO)).toBe('ingreso');
  });

  it('con el interruptor apagado vuelve a ser traspaso', () => {
    preferencias.cargasBancariasIngreso = false;
    expect(tipoDe(carga(), YO)).toBe('traspaso');
  });

  it('otras cargas de saldo siguen siendo traspasos', () => {
    expect(tipoDe(carga({ descripcion: '' }), YO)).toBe('traspaso');
    expect(tipoDe(carga({ descripcion: 'Carga en efectivo' }), YO)).toBe('traspaso');
  });

  it('una carga que no es para mí no cuenta como mi ingreso', () => {
    expect(tipoDe(carga({ cobrador: '999', pagador: '999' }), YO)).not.toBe('ingreso');
  });

  it('lo que el usuario eligió a mano manda sobre el interruptor', () => {
    expect(tipoDe(carga({ tipoUsuario: 'traspaso' }), YO)).toBe('traspaso');
    preferencias.cargasBancariasIngreso = false;
    expect(tipoDe(carga({ tipoUsuario: 'ingreso' }), YO)).toBe('ingreso');
    expect(tipoDe(carga({ tipoUsuario: 'gasto' }), YO)).toBe('gasto');
  });

  it('suma a los ingresos de los totales y los gráficos, y no a los gastos', () => {
    const movs = [carga(), carga({ id: 'c2', monto: 200_000 })];
    expect(totales(movs, YO).get('ARS')).toEqual({ ingresos: 1_500_000, gastos: 0, ahorro: 1_500_000 });
    expect(ingresosDe(movs, YO, 'ARS').map((g) => g.centavos)).toEqual([130_000_000, 20_000_000]);
    expect(gastosDe(movs, YO, 'ARS')).toEqual([]);
    preferencias.cargasBancariasIngreso = false;
    expect(totales(movs, YO).get('ARS')).toBeUndefined();
  });

  it('una carga sin aprobar no suma', () => {
    expect(totales([carga({ estado: 'pending' })], YO).get('ARS')).toBeUndefined();
  });
});
