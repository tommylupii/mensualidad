export type Sentido = 'ingreso' | 'egreso' | 'propio' | '?';
export type Tipo = 'gasto' | 'ingreso' | 'traspaso';
export type Periodo = 'semana' | 'mes' | 'anio';

export const TIPOS: Tipo[] = ['gasto', 'ingreso', 'traspaso'];

export interface Movimiento {
  id: string;
  alias?: string;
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

export const preferencias = { cargasBancariasIngreso: true };

export const esCargaBancaria = (m: Movimiento) =>
  m.operacion === 'account_fund' && /^bank[\s_-]?transfer$/i.test(m.descripcion.trim());

export function tipoAutomatico(m: Movimiento, yo: string): Tipo {
  if (preferencias.cargasBancariasIngreso && esCargaBancaria(m) && m.cobrador === yo) return 'ingreso';
  if (m.operacion === 'account_fund' || m.operacion === 'partition_transfer') return 'traspaso';
  const s = sentido(m, yo);
  return s === 'egreso' ? 'gasto' : s === 'ingreso' ? 'ingreso' : 'traspaso';
}

export const tipoDe = (m: Movimiento, yo: string): Tipo => m.tipoUsuario ?? tipoAutomatico(m, yo);

export const cuenta = (m: Movimiento) => m.estado === 'approved';

export function tamanoMonto(texto: string): 'normal' | 'largo' | 'muy-largo' {
  return texto.length > 15 ? 'muy-largo' : texto.length > 11 ? 'largo' : 'normal';
}

export const esManual = (m: Movimiento) => m.fuente === 'manual';

const dos = (n: number) => String(n).padStart(2, '0');

export function aFechaLocal(d: Date): string {
  return `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}T${dos(d.getHours())}:${dos(d.getMinutes())}`;
}

export function deFechaLocal(texto: string, ahora: Date): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(texto);
  if (!m) return null;
  const [anio, mes, dia, hora, min] = m.slice(1).map(Number);
  const d = new Date(anio, mes - 1, dia, hora, min);
  if (d.getFullYear() !== anio || d.getMonth() !== mes - 1 || d.getDate() !== dia || d.getHours() !== hora) return null;
  return d.getTime() <= ahora.getTime() + 60_000 ? d.toISOString() : null;
}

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

function entradasDe(movs: Movimiento[], yo: string, moneda: string, tipo: Tipo): Gasto[] {
  return movs
    .filter((m) => cuenta(m) && m.moneda === moneda && tipoDe(m, yo) === tipo)
    .map((m) => ({
      t: Date.parse(m.fecha),
      centavos: Math.round((m.monto - m.devuelto) * 100),
      categoria: m.categoria,
    }))
    .filter((g) => Number.isFinite(g.t));
}

export const gastosDe = (movs: Movimiento[], yo: string, moneda: string): Gasto[] => entradasDe(movs, yo, moneda, 'gasto');
export const ingresosDe = (movs: Movimiento[], yo: string, moneda: string): Gasto[] => entradasDe(movs, yo, moneda, 'ingreso');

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

export type TipoActual = 'conteo' | 'mes' | 'todo';

export function desdeActual(conteo: string, reinicio: string, ahora: Date): { desde: Date | null; tipo: TipoActual } {
  const mensual = reinicioMensual(reinicio);
  const pivote = desdeConteo(conteo, ahora, mensual);
  if (pivote) return { desde: pivote, tipo: 'conteo' };
  return mensual ? { desde: inicioPeriodo('mes', ahora), tipo: 'mes' } : { desde: null, tipo: 'todo' };
}

export interface TramoPeriodo { desde: Date | null; hasta: Date }
export interface EstadoPeriodo { desde: Date | null; mensual: boolean }

const mesSiguiente = (d: Date) => new Date(d.getFullYear(), d.getMonth() + 1, 1);

export function cortarPeriodos(previo: EstadoPeriodo, actual: EstadoPeriodo): TramoPeriodo[] {
  if (!actual.desde) return [];
  if (previo.desde && previo.desde.getTime() >= actual.desde.getTime()) return [];
  const tramos: TramoPeriodo[] = [];
  let inicio = previo.desde;
  if (previo.mensual && inicio) {
    for (let corte = mesSiguiente(inicio); corte < actual.desde; corte = mesSiguiente(corte)) {
      tramos.push({ desde: inicio, hasta: corte });
      inicio = corte;
    }
  }
  tramos.push({ desde: inicio, hasta: actual.desde });
  return tramos;
}

export const claveMes = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

export function accionTopesDelMes(
  ultimoMes: string, ahora: Date, mensual: boolean, hayTopes: boolean, preguntar: boolean,
): 'nada' | 'marcar' | 'preguntar' {
  const mes = claveMes(ahora);
  if (ultimoMes === mes) return 'nada';
  if (ultimoMes === '') return 'marcar';
  return mensual && hayTopes && preguntar ? 'preguntar' : 'marcar';
}

export function barrasDiarias(gastos: Gasto[], desde: Date, hasta: Date): Barra[] {
  const tramos: Barra[] = [];
  for (let d = new Date(desde.getFullYear(), desde.getMonth(), desde.getDate()); d < hasta; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) {
    const siguiente = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
    tramos.push({ desde: d, hasta: siguiente, total: totalEntre(gastos, d, siguiente) });
  }
  return tramos;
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

export function escalaEje(maximo: number): { tope: number; marcas: number[] } {
  if (!(maximo > 0)) return { tope: 0, marcas: [] };
  const crudo = maximo / 3;
  const magnitud = 10 ** Math.floor(Math.log10(crudo));
  const paso = [1, 2, 2.5, 5, 10].map((f) => f * magnitud).find((p) => p >= crudo - 1e-12)!;
  const cantidad = Math.max(1, Math.ceil(maximo / paso - 1e-9));
  const marcas = Array.from({ length: cantidad }, (_, i) => Number((paso * (i + 1)).toPrecision(12)));
  return { tope: marcas[cantidad - 1], marcas };
}

export function etiquetaEje(valor: number): string {
  const n = (x: number) => x.toLocaleString('es-AR', { maximumFractionDigits: 1 });
  if (valor >= 1_000_000) return `${n(valor / 1_000_000)} M`;
  if (valor >= 1000) return `${n(valor / 1000)} mil`;
  return n(valor);
}

export function deslizamiento(dx: number, dy: number, milisegundos: number): -1 | 0 | 1 {
  if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.5 || milisegundos > 800) return 0;
  return dx > 0 ? -1 : 1;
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

const ETIQUETAS_OPERACION: Record<string, string> = {
  regular_payment: 'Pago',
  recurring_payment: 'Suscripción',
  money_transfer: 'Transferencia',
  account_fund: 'Carga de saldo',
  partition_transfer: 'Reserva',
  manual: 'A mano',
};

export const etiquetaOperacion = (operacion: string) => ETIQUETAS_OPERACION[operacion] ?? 'Movimiento';

export const tituloDe = (m: Movimiento) => m.alias || m.descripcion.trim() || etiquetaOperacion(m.operacion);

export const claveDescripcion = (descripcion: string) =>
  descripcion.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();

export function coincideTexto(m: Movimiento, consulta: string): boolean {
  const q = claveDescripcion(consulta);
  if (!q) return true;
  const campos = [m.alias ?? '', m.descripcion, etiquetaOperacion(m.operacion)].map(claveDescripcion);
  if (campos.some((c) => c.includes(q))) return true;
  const numero = consulta.replace(/[\s$]/g, '');
  if (!/^[\d.,]+$/.test(numero) || !/\d/.test(numero)) return false;
  const limpio = numero.includes(',') ? numero.replace(/\./g, '').replace(',', '.')
    : /^\d{1,3}(\.\d{3})+$/.test(numero) ? numero.replace(/\./g, '') : numero;
  const monto = Math.round((m.monto - m.devuelto) * 100) / 100;
  return Number(limpio) === monto || String(monto).includes(limpio);
}

function diaLocal(texto: string): Date | null {
  const f = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto);
  if (!f) return null;
  const d = new Date(Number(f[1]), Number(f[2]) - 1, Number(f[3]));
  return d.getFullYear() === Number(f[1]) && d.getMonth() === Number(f[2]) - 1 && d.getDate() === Number(f[3]) ? d : null;
}

export function enRango(m: Movimiento, desde: string, hasta: string): boolean {
  const t = Date.parse(m.fecha);
  const ini = diaLocal(desde);
  const fin = diaLocal(hasta);
  if (ini && t < ini.getTime()) return false;
  if (fin && t >= new Date(fin.getFullYear(), fin.getMonth(), fin.getDate() + 1).getTime()) return false;
  return true;
}

export const SIN_CATEGORIA = '__sin__';

export const coincideCategoria = (m: Movimiento, categoria: string | null) =>
  categoria === null || (categoria === SIN_CATEGORIA ? !m.categoria : m.categoria === categoria);

export const esGastoPendiente = (m: Movimiento, yo: string) =>
  cuenta(m) && !m.categoria && tipoDe(m, yo) === 'gasto';

export const pendientes = (movs: Movimiento[], yo: string) => movs.filter((m) => esGastoPendiente(m, yo));

export function iguales(movs: Movimiento[], yo: string, m: Movimiento): Movimiento[] {
  const clave = claveDescripcion(m.descripcion);
  if (!clave) return [];
  return pendientes(movs, yo).filter((o) => o.id !== m.id && claveDescripcion(o.descripcion) === clave);
}

export function siguientePendiente(movs: Movimiento[], yo: string, omitidos: ReadonlySet<string>): Movimiento | null {
  const candidatos = pendientes(movs, yo).filter((m) => !omitidos.has(m.id));
  const cantidad = new Map<string, number>();
  for (const m of candidatos) {
    const clave = claveDescripcion(m.descripcion);
    if (clave) cantidad.set(clave, (cantidad.get(clave) ?? 0) + 1);
  }
  const peso = (m: Movimiento) => cantidad.get(claveDescripcion(m.descripcion)) ?? 1;
  let mejor: Movimiento | null = null;
  for (const m of candidatos) {
    if (!mejor || peso(m) > peso(mejor) || (peso(m) === peso(mejor) && Date.parse(m.fecha) > Date.parse(mejor.fecha))) {
      mejor = m;
    }
  }
  return mejor;
}

export interface Dia { dia: Date; movimientos: Movimiento[] }

export function agruparPorDia(movs: Movimiento[]): Dia[] {
  const grupos = new Map<string, Dia>();
  for (const m of movs) {
    const f = new Date(m.fecha);
    const clave = `${f.getFullYear()}-${f.getMonth()}-${f.getDate()}`;
    const grupo = grupos.get(clave) ?? { dia: new Date(f.getFullYear(), f.getMonth(), f.getDate()), movimientos: [] };
    grupo.movimientos.push(m);
    grupos.set(clave, grupo);
  }
  return [...grupos.values()].sort((a, b) => b.dia.getTime() - a.dia.getTime());
}

export function gastoMesYMesPrevio(gastos: Gasto[], ahora: Date): { actual: number; previo: number } {
  const inicio = inicioPeriodo('mes', ahora);
  const inicioPrevio = sumarPeriodo('mes', inicio, -1);
  const tramo = new Date(Math.min(
    inicio.getTime(),
    new Date(inicioPrevio.getFullYear(), inicioPrevio.getMonth(), ahora.getDate() + 1).getTime(),
  ));
  return {
    actual: totalEntre(gastos, inicio, sumarPeriodo('mes', inicio, 1)),
    previo: totalEntre(gastos, inicioPrevio, tramo),
  };
}

export type EstadoTope = 'ok' | 'cerca' | 'pasado';

export interface AvanceTope {
  categoria: string;
  tope: number;
  gastado: number;
  restante: number;
  porcentaje: number;
  estado: EstadoTope;
}

export interface Presupuesto { filas: AvanceTope[]; sinCategoria: number }

export function avancePresupuesto(
  gastos: Gasto[], topes: ReadonlyMap<string, number>, desde: Date, hasta: Date,
): Presupuesto {
  const gastado = new Map<string | null, number>();
  for (const g of gastos) {
    if (g.t >= desde.getTime() && g.t < hasta.getTime()) {
      gastado.set(g.categoria, (gastado.get(g.categoria) ?? 0) + g.centavos);
    }
  }
  const filas: AvanceTope[] = [];
  for (const [categoria, tope] of topes) {
    if (!(tope > 0)) continue;
    const usado = gastado.get(categoria) ?? 0;
    filas.push({
      categoria,
      tope: tope / 100,
      gastado: usado / 100,
      restante: (tope - usado) / 100,
      porcentaje: (usado / tope) * 100,
      estado: usado > tope ? 'pasado' : usado * 10 >= tope * 8 ? 'cerca' : 'ok',
    });
  }
  filas.sort((a, b) => b.porcentaje - a.porcentaje);
  return { filas, sinCategoria: (gastado.get(null) ?? 0) / 100 };
}

export function montoACentavos(texto: string): number | null {
  let t = texto.replace(/[\s$]/g, '');
  if (!t) return null;
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  const centavos = Math.round(Number(t) * 100);
  return centavos > 0 && Number.isSafeInteger(centavos) ? centavos : null;
}

export function reinicioMensual(valor: string): boolean {
  return valor !== '0';
}

export function desdeConteo(valor: string, ahora: Date, mensual = true): Date | null {
  const t = Date.parse(valor);
  if (!valor || !Number.isFinite(t)) return null;
  const pivote = new Date(t);
  if (pivote > ahora) return null;
  return !mensual || pivote >= inicioPeriodo('mes', ahora) ? pivote : null;
}

const diaDe = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
const diasCalendario = (desde: Date, hasta: Date) => Math.round((diaDe(hasta) - diaDe(desde)) / 86_400_000);

export interface Ritmo { dias: number; porDia: number; proyeccion: number | null }

export function ritmo(total: number, inicio: Date, ahora: Date, fin: Date | null): Ritmo | null {
  if (ahora.getTime() < inicio.getTime()) return null;
  const enCurso = fin === null || ahora.getTime() < fin.getTime();
  const hasta = enCurso ? ahora : new Date(fin!.getTime() - 1);
  const dias = diasCalendario(inicio, hasta) + 1;
  const porDia = total / dias;
  const proyeccion = enCurso && fin !== null ? Math.round(porDia * diasCalendario(inicio, fin) * 100) / 100 : null;
  return { dias, porDia, proyeccion };
}

export function mayoresMovimientos(
  movs: Movimiento[], yo: string, tipo: 'gasto' | 'ingreso', moneda: string,
  desde: Date, hasta: Date, categoria: string | null, n = 5,
): Movimiento[] {
  return movs
    .filter((m) => cuenta(m) && m.moneda === moneda && tipoDe(m, yo) === tipo && coincideCategoria(m, categoria)
      && Date.parse(m.fecha) >= desde.getTime() && Date.parse(m.fecha) < hasta.getTime())
    .sort((a, b) => (b.monto - b.devuelto) - (a.monto - a.devuelto) || b.fecha.localeCompare(a.fecha))
    .slice(0, n);
}

export interface Comercio { nombre: string; veces: number; total: number }

export function comerciosFrecuentes(
  movs: Movimiento[], yo: string, moneda: string, desde: Date, hasta: Date, categoria: string | null, n = 5,
): Comercio[] {
  const grupos = new Map<string, { nombre: string; veces: number; centavos: number }>();
  for (const m of movs) {
    const t = Date.parse(m.fecha);
    if (!cuenta(m) || m.moneda !== moneda || tipoDe(m, yo) !== 'gasto' || !coincideCategoria(m, categoria)
      || !(t >= desde.getTime() && t < hasta.getTime())) continue;
    const nombre = tituloDe(m);
    const clave = nombre.toLowerCase();
    const g = grupos.get(clave) ?? { nombre, veces: 0, centavos: 0 };
    g.veces += 1;
    g.centavos += Math.round((m.monto - m.devuelto) * 100);
    grupos.set(clave, g);
  }
  return [...grupos.values()]
    .map((g) => ({ nombre: g.nombre, veces: g.veces, total: g.centavos / 100 }))
    .sort((a, b) => b.total - a.total || b.veces - a.veces || a.nombre.localeCompare(b.nombre, 'es'))
    .slice(0, n);
}

export interface NetoMes { desde: Date; hasta: Date; total: number }

export function netoPorMes(ingresos: Gasto[], gastos: Gasto[], ultimoMes: Date, cantidad = 6): NetoMes[] {
  const suma = (lista: Gasto[], d: Date, h: Date) =>
    lista.reduce((s, g) => (g.t >= d.getTime() && g.t < h.getTime() ? s + g.centavos : s), 0);
  return Array.from({ length: cantidad }, (_, i) => {
    const desde = new Date(ultimoMes.getFullYear(), ultimoMes.getMonth() - (cantidad - 1 - i), 1);
    const hasta = new Date(desde.getFullYear(), desde.getMonth() + 1, 1);
    return { desde, hasta, total: (suma(ingresos, desde, hasta) - suma(gastos, desde, hasta)) / 100 };
  });
}

export const mesMasViejo = (movs: readonly Movimiento[], actual: string) =>
  movs.reduce((menor, m) => (mesDe(m.fecha) < menor ? mesDe(m.fecha) : menor), actual);
