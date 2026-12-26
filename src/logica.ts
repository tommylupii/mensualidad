export type Sentido = 'ingreso' | 'egreso' | 'propio' | '?';
export type Tipo = 'gasto' | 'ingreso' | 'neutro';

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
  tipoUsuario: Tipo | null;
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
  if (m.operacion === 'account_fund' || m.operacion === 'partition_transfer') return 'neutro';
  const s = sentido(m, yo);
  return s === 'egreso' ? 'gasto' : s === 'ingreso' ? 'ingreso' : 'neutro';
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
    if (!cuenta(m) || tipo === 'neutro') continue;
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
