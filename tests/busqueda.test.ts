import { describe, expect, it } from 'vitest';
import { coincideCategoria, coincideTexto, enRango, SIN_CATEGORIA, type Movimiento } from '../src/logica';

const mov = (extra: Partial<Movimiento> = {}): Movimiento => ({
  id: '1', fuente: 'mercadopago', fecha: new Date(2027, 0, 10, 12, 0).toISOString(), monto: 2500.5, devuelto: 0, moneda: 'ARS', estado: 'approved',
  operacion: 'regular_payment', medio: '', pagador: '111', cobrador: '222', descripcion: 'Supermercado Día', categoria: null, tipoUsuario: null, ...extra,
});

describe('buscar por texto', () => {
  it('sin consulta coincide todo', () => {
    expect(coincideTexto(mov(), '')).toBe(true);
    expect(coincideTexto(mov(), '   ')).toBe(true);
  });

  it('ignora mayúsculas, tildes y espacios de más', () => {
    expect(coincideTexto(mov(), 'DIA')).toBe(true);
    expect(coincideTexto(mov(), '  super   dia ')).toBe(false);
    expect(coincideTexto(mov(), 'mercado')).toBe(true);
    expect(coincideTexto(mov(), 'farmacia')).toBe(false);
  });

  it('también busca por el nombre de la regla y por el tipo de operación', () => {
    expect(coincideTexto(mov({ alias: 'Súper de la esquina' }), 'esquina')).toBe(true);
    expect(coincideTexto(mov({ operacion: 'recurring_payment', descripcion: '' }), 'suscripcion')).toBe(true);
    expect(coincideTexto(mov({ operacion: 'manual', descripcion: 'Kiosco' }), 'a mano')).toBe(true);
  });

  it('busca por monto con o sin puntos y coma', () => {
    expect(coincideTexto(mov(), '2500')).toBe(true);
    expect(coincideTexto(mov(), '2.500')).toBe(true);
    expect(coincideTexto(mov(), '2500,50')).toBe(true);
    expect(coincideTexto(mov(), '$ 2500.5')).toBe(true);
    expect(coincideTexto(mov(), '9999')).toBe(false);
  });

  it('el monto descuenta lo devuelto, y un texto con letras no se busca como monto', () => {
    expect(coincideTexto(mov({ devuelto: 500.5 }), '2000')).toBe(true);
    expect(coincideTexto(mov({ devuelto: 500.5 }), '2500')).toBe(false);
    expect(coincideTexto(mov({ descripcion: 'Pago' }), '2x5')).toBe(false);
  });
});

describe('buscar por fechas', () => {
  it('desde y hasta son inclusivos y cada uno es opcional', () => {
    const m = mov();
    expect(enRango(m, '', '')).toBe(true);
    expect(enRango(m, '2027-01-10', '2027-01-10')).toBe(true);
    expect(enRango(m, '2027-01-11', '')).toBe(false);
    expect(enRango(m, '', '2027-01-09')).toBe(false);
    expect(enRango(m, '2027-01-01', '2027-01-31')).toBe(true);
  });

  it('el último instante del día "hasta" cuenta y el primero del "desde" también', () => {
    expect(enRango(mov({ fecha: new Date(2027, 0, 10, 23, 59, 59).toISOString() }), '', '2027-01-10')).toBe(true);
    expect(enRango(mov({ fecha: new Date(2027, 0, 11, 0, 0, 0).toISOString() }), '', '2027-01-10')).toBe(false);
    expect(enRango(mov({ fecha: new Date(2027, 0, 10, 0, 0, 0).toISOString() }), '2027-01-10', '')).toBe(true);
  });

  it('una fecha imposible se ignora', () => {
    expect(enRango(mov(), '2027-02-31', 'hola')).toBe(true);
  });
});

describe('filtrar por categoría', () => {
  it('todas, sin categoría o una en particular', () => {
    expect(coincideCategoria(mov(), null)).toBe(true);
    expect(coincideCategoria(mov(), SIN_CATEGORIA)).toBe(true);
    expect(coincideCategoria(mov({ categoria: 'ocio' }), SIN_CATEGORIA)).toBe(false);
    expect(coincideCategoria(mov({ categoria: 'ocio' }), 'ocio')).toBe(true);
    expect(coincideCategoria(mov({ categoria: 'ocio' }), 'hogar')).toBe(false);
  });
});

describe('consultas raras', () => {
  it('un punto o una coma solos no coinciden con montos con decimales', () => {
    expect(coincideTexto(mov(), '.')).toBe(false);
    expect(coincideTexto(mov(), ',')).toBe(false);
  });
});
