import { describe, expect, it } from 'vitest';
import {
  comerciosFrecuentes, gastosDe, ingresosDe, mayoresMovimientos, netoPorMes, ritmo, SIN_CATEGORIA, type Movimiento,
} from '../src/logica';

const YO = '111';
let n = 0;
const mov = (dia: number, monto: number, extra: Partial<Movimiento> = {}, mes = 3): Movimiento => ({
  id: `m${n++}`, fuente: 'mercadopago', fecha: new Date(2027, mes - 1, dia, 12).toISOString(), monto, devuelto: 0,
  moneda: 'ARS', estado: 'approved', operacion: 'regular_payment', medio: '', pagador: YO, cobrador: '222',
  descripcion: 'Compra', categoria: null, tipoUsuario: null, ...extra,
});
const ingreso = (dia: number, monto: number, mes = 3) => mov(dia, monto, { pagador: '222', cobrador: YO }, mes);
const d = (dia: number, mes = 3, hora = 12) => new Date(2027, mes - 1, dia, hora);

describe('ingresos para los gráficos', () => {
  it('separa gastos e ingresos de la moneda elegida y descarta traspasos y pagos sin aprobar', () => {
    const movs = [
      mov(1, 100), ingreso(2, 500), mov(3, 70, { tipoUsuario: 'traspaso' }),
      mov(4, 10, { estado: 'pending' }), ingreso(5, 9, 3), mov(6, 8, { moneda: 'USD' }),
    ];
    expect(gastosDe(movs, YO, 'ARS').map((g) => g.centavos)).toEqual([10000]);
    expect(ingresosDe(movs, YO, 'ARS').map((g) => g.centavos)).toEqual([50000, 900]);
  });

  it('descuenta lo devuelto', () => {
    expect(ingresosDe([{ ...ingreso(2, 500), devuelto: 100 }], YO, 'ARS')[0].centavos).toBe(40000);
  });
});

describe('ritmo de gasto y proyección', () => {
  it('a mitad de mes proyecta el cierre con el promedio diario', () => {
    const r = ritmo(1000, d(1), d(10), d(1, 4, 0))!;
    expect(r.dias).toBe(10);
    expect(r.porDia).toBe(100);
    expect(r.proyeccion).toBe(3100);
  });

  it('el primer día cuenta como un día completo', () => {
    expect(ritmo(500, d(1), d(1, 3, 20), d(1, 4, 0))).toMatchObject({ dias: 1, porDia: 500, proyeccion: 15500 });
  });

  it('en un período cerrado promedia sobre todos sus días y no proyecta', () => {
    const r = ritmo(3000, d(1, 2, 0), d(15, 3), d(1, 3, 0))!;
    expect(r).toMatchObject({ dias: 28, proyeccion: null });
    expect(r.porDia).toBeCloseTo(3000 / 28);
  });

  it('sin fecha de fin promedia hasta hoy y no proyecta', () => {
    expect(ritmo(900, d(1), d(3), null)).toMatchObject({ dias: 3, porDia: 300, proyeccion: null });
  });

  it('antes de que empiece no hay ritmo', () => {
    expect(ritmo(0, d(10), d(5), d(1, 4, 0))).toBeNull();
  });

  it('redondea la proyección a centavos', () => {
    expect(ritmo(100, d(1), d(3), d(1, 4, 0))!.proyeccion).toBe(1033.33);
  });
});

describe('gastos más grandes y comercios', () => {
  const movs = [
    mov(1, 100, { descripcion: 'Kiosco' }), mov(2, 900, { descripcion: 'Alquiler', categoria: 'hogar' }),
    mov(3, 50, { descripcion: 'kiosco' }), mov(4, 300, { descripcion: 'Súper', categoria: 'comida' }),
    mov(5, 60, { descripcion: 'Kiosco', categoria: 'comida' }), mov(6, 40, { descripcion: 'Viejo' }, 2),
    ingreso(7, 5000),
  ];

  it('ordena los gastos por monto, sin ingresos ni otros períodos', () => {
    const r = mayoresMovimientos(movs, YO, 'gasto', 'ARS', d(1, 3, 0), d(1, 4, 0), null, 3);
    expect(r.map((m) => m.descripcion)).toEqual(['Alquiler', 'Súper', 'Kiosco']);
  });

  it('los ingresos se piden aparte', () => {
    expect(mayoresMovimientos(movs, YO, 'ingreso', 'ARS', d(1, 3, 0), d(1, 4, 0), null)).toHaveLength(1);
  });

  it('filtra por categoría y por sin categoría', () => {
    const cat = mayoresMovimientos(movs, YO, 'gasto', 'ARS', d(1, 3, 0), d(1, 4, 0), 'comida');
    expect(cat.map((m) => m.descripcion)).toEqual(['Súper', 'Kiosco']);
    const sin = mayoresMovimientos(movs, YO, 'gasto', 'ARS', d(1, 3, 0), d(1, 4, 0), SIN_CATEGORIA);
    expect(sin.map((m) => m.descripcion)).toEqual(['Kiosco', 'kiosco']);
  });

  it('agrupa comercios sin distinguir mayúsculas y cuenta las veces', () => {
    const r = comerciosFrecuentes(movs, YO, 'ARS', d(1, 3, 0), d(1, 4, 0), null);
    expect(r[0]).toEqual({ nombre: 'Alquiler', veces: 1, total: 900 });
    expect(r.find((c) => c.nombre === 'Kiosco')).toEqual({ nombre: 'Kiosco', veces: 3, total: 210 });
    expect(r.map((c) => c.nombre)).not.toContain('Viejo');
  });

  it('respeta el límite y la categoría', () => {
    expect(comerciosFrecuentes(movs, YO, 'ARS', d(1, 3, 0), d(1, 4, 0), null, 2)).toHaveLength(2);
    expect(comerciosFrecuentes(movs, YO, 'ARS', d(1, 3, 0), d(1, 4, 0), 'hogar')).toHaveLength(1);
  });
});

describe('lo que sobró por mes', () => {
  it('resta gastos de ingresos mes a mes, con meses vacíos en cero', () => {
    const movs = [ingreso(5, 1000, 1), mov(6, 400, {}, 1), mov(7, 300, {}, 3), ingreso(8, 50, 3)];
    const r = netoPorMes(ingresosDe(movs, YO, 'ARS'), gastosDe(movs, YO, 'ARS'), d(1, 3), 3);
    expect(r.map((x) => x.total)).toEqual([600, 0, -250]);
    expect(r[0].desde).toEqual(new Date(2027, 0, 1));
    expect(r[2].hasta).toEqual(new Date(2027, 3, 1));
  });

  it('cruza el cambio de año y usa seis meses por defecto', () => {
    const r = netoPorMes([], [], d(2, 2));
    expect(r).toHaveLength(6);
    expect(r[0].desde).toEqual(new Date(2026, 8, 1));
  });

  it('suma en centavos sin arrastrar errores de punto flotante', () => {
    const movs = [ingreso(1, 0.3), mov(2, 0.1), mov(3, 0.2)];
    expect(netoPorMes(ingresosDe(movs, YO, 'ARS'), gastosDe(movs, YO, 'ARS'), d(1, 3), 1)[0].total).toBe(0);
  });
});
