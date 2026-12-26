export type Sentido = 'ingreso' | 'egreso' | 'propio' | '?';
export type Tipo = 'gasto' | 'ingreso' | 'traspaso';
export type Periodo = 'semana' | 'mes' | 'anio';

export const TIPOS: Tipo[] = ['gasto', 'ingreso', 'traspaso'];

export interface Movimiento {
  id: string;
  fuente: string;
  fecha: string;
  monto: number;
  devuelto: number;
  moneda: string;
  estado: string;
  operacion: string;
  medio: string;
  pagador: string;
  cobrador: string;
  descripcion: string;
  categoria: string | null;
  tipoUsuario: Tipo | null;
}

export function normalizarTipo(t: unknown): Tipo | null {
  if (t === 'neutro') return 'traspaso';
  return t === 'gasto' || t === 'ingreso' || t === 'traspaso' ? t : null;
}

export function desdePago(p: any): Movimiento {
  return {
    id: `mp:${p.id}`,
    fuente: 'mercadopago',
    fecha: String(p.date_approved ?? p.date_created ?? ''),
    monto: Number(p.transaction_amount ?? 0),
    devuelto: Number(p.transaction_amount_refunded ?? 0),
    moneda: String(p.currency_id ?? 'ARS'),
    estado: String(p.status ?? ''),
    operacion: String(p.operation_type ?? ''),
    medio: String(p.payment_type_id ?? ''),
    pagador: String(p.payer_id ?? p.payer?.id ?? ''),
    cobrador: String(p.collector_id ?? p.collector?.id ?? ''),
    descripcion: String(p.description ?? ''),
    categoria: null,
    tipoUsuario: null,
  };
}

export function usuarioDesdeToken(token: string): string {
  return /^APP_USR-.+-(\d+)$/.exec(token.trim())?.[1] ?? '';
}

export function sentido(m: Movimiento, yo: string): Sentido {
  const cobro = m.cobrador === yo;
  const pago = m.pagador === yo;
  if (cobro && pago) return 'propio';
  if (cobro) return 'ingreso';
  if (pago) return 'egreso';
  return '?';
}

export function tipoAutomatico(m: Movimiento, yo: string): Tipo {
  if (m.operacion === 'account_fund' || m.operacion === 'partition_transfer') return 'traspaso';
  const s = sentido(m, yo);
  return s === 'egreso' ? 'gasto' : s === 'ingreso' ? 'ingreso' : 'traspaso';
}

export const tipoDe = (m: Movimiento, yo: string): Tipo => m.tipoUsuario ?? tipoAutomatico(m, yo);

export const cuenta = (m: Movimiento) => m.estado === 'approved';

export function mesDe(fecha: string): string {
  const d = new Date(fecha);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export interface Totales { ingresos: number; gastos: number; ahorro: number }

export function totales(movs: Movimiento[], yo: string): Map<string, Totales> {
  const centavos = new Map<string, { ingresos: number; gastos: number }>();
  for (const m of movs) {
    const tipo = tipoDe(m, yo);
    if (!cuenta(m) || tipo === 'traspaso') continue;
    const t = centavos.get(m.moneda) ?? { ingresos: 0, gastos: 0 };
    t[tipo === 'gasto' ? 'gastos' : 'ingresos'] += Math.round((m.monto - m.devuelto) * 100);
    centavos.set(m.moneda, t);
  }
  return new Map([...centavos].map(([moneda, t]) => [moneda, {
    ingresos: t.ingresos / 100,
    gastos: t.gastos / 100,
    ahorro: (t.ingresos - t.gastos) / 100,
  }]));
}

export interface Gasto { t: number; centavos: number; categoria: string | null }

export function gastosDe(movs: Movimiento[], yo: string, moneda: string): Gasto[] {
  return movs
    .filter((m) => cuenta(m) && m.moneda === moneda && tipoDe(m, yo) === 'gasto')
    .map((m) => ({
      t: Date.parse(m.fecha),
      centavos: Math.round((m.monto - m.devuelto) * 100),
      categoria: m.categoria,
    }))
    .filter((g) => Number.isFinite(g.t));
}

export function monedasDeGastos(movs: Movimiento[], yo: string): string[] {
  const cantidad = new Map<string, number>();
  for (const m of movs) {
    if (cuenta(m) && tipoDe(m, yo) === 'gasto') cantidad.set(m.moneda, (cantidad.get(m.moneda) ?? 0) + 1);
  }
  return [...cantidad].sort((a, b) => b[1] - a[1]).map(([moneda]) => moneda);
}

export function inicioPeriodo(p: Periodo, d: Date): Date {
  if (p === 'semana') {
    const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
    return x;
  }
  if (p === 'mes') return new Date(d.getFullYear(), d.getMonth(), 1);
  return new Date(d.getFullYear(), 0, 1);
}

export function sumarPeriodo(p: Periodo, inicio: Date, n: number): Date {
  const x = new Date(inicio);
  if (p === 'semana') x.setDate(x.getDate() + 7 * n);
  else if (p === 'mes') x.setMonth(x.getMonth() + n);
  else x.setFullYear(x.getFullYear() + n);
  return x;
}

export const totalEntre = (gastos: Gasto[], desde: Date, hasta: Date): number =>
  gastos.reduce((s, g) => (g.t >= desde.getTime() && g.t < hasta.getTime() ? s + g.centavos : s), 0) / 100;

export interface Barra { desde: Date; hasta: Date; total: number }

export function barras(gastos: Gasto[], p: Periodo, inicio: Date): Barra[] {
  const fin = sumarPeriodo(p, inicio, 1);
  const tramos: { desde: Date; hasta: Date }[] = [];
  if (p === 'anio') {
    for (let m = 0; m < 12; m++) {
      tramos.push({ desde: new Date(inicio.getFullYear(), m, 1), hasta: new Date(inicio.getFullYear(), m + 1, 1) });
    }
  } else {
    for (let d = new Date(inicio); d < fin; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) {
      tramos.push({ desde: d, hasta: new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1) });
    }
  }
  return tramos.map((t) => ({ ...t, total: totalEntre(gastos, t.desde, t.hasta) }));
}

export interface PorCategoria { categoria: string | null; total: number }

export function porCategoria(gastos: Gasto[], desde: Date, hasta: Date): PorCategoria[] {
  const centavos = new Map<string | null, number>();
  for (const g of gastos) {
    if (g.t >= desde.getTime() && g.t < hasta.getTime()) {
      centavos.set(g.categoria, (centavos.get(g.categoria) ?? 0) + g.centavos);
    }
  }
  return [...centavos].map(([categoria, c]) => ({ categoria, total: c / 100 })).sort((a, b) => b.total - a.total);
}
