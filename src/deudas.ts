import { claveDescripcion, cuenta, tipoDe, type Movimiento } from './logica';
import { centavosDe, coincide } from './aportes';

export type SentidoDeuda = 'debo' | 'me_deben';
export const SENTIDOS: SentidoDeuda[] = ['debo', 'me_deben'];

export interface Deuda { id: string; movimiento: string; persona: string; sentido: SentidoDeuda; centavos: number }
export interface PagoDeuda { id: string; deuda: string; fecha: string; centavos: number; movimiento: string | null }
export interface SugerenciaDeuda { deuda: Deuda; movimiento: Movimiento }

export const pagado = (deuda: Deuda, pagos: readonly PagoDeuda[]): number =>
  pagos.filter((p) => p.deuda === deuda.id).reduce((s, p) => s + p.centavos, 0);

export const saldo = (deuda: Deuda, pagos: readonly PagoDeuda[]): number =>
  Math.max(0, deuda.centavos - pagado(deuda, pagos));

export interface ResumenPersona { clave: string; persona: string; debo: number; meDeben: number; deudas: Deuda[] }

export function porPersona(deudas: readonly Deuda[], pagos: readonly PagoDeuda[]): ResumenPersona[] {
  const grupos = new Map<string, ResumenPersona>();
  for (const d of deudas) {
    const clave = claveDescripcion(d.persona);
    const g = grupos.get(clave) ?? { clave, persona: d.persona, debo: 0, meDeben: 0, deudas: [] };
    const resta = saldo(d, pagos);
    if (d.sentido === 'debo') g.debo += resta; else g.meDeben += resta;
    g.deudas.push(d);
    grupos.set(clave, g);
  }
  return [...grupos.values()]
    .filter((g) => g.debo > 0 || g.meDeben > 0)
    .sort((a, b) => (b.debo + b.meDeben) - (a.debo + a.meDeben) || a.persona.localeCompare(b.persona, 'es'));
}

export function totalesDeuda(deudas: readonly Deuda[], pagos: readonly PagoDeuda[]): { debo: number; meDeben: number } {
  let debo = 0;
  let meDeben = 0;
  for (const d of deudas) {
    if (d.sentido === 'debo') debo += saldo(d, pagos); else meDeben += saldo(d, pagos);
  }
  return { debo, meDeben };
}

export function sugerenciasDeuda(
  movs: readonly Movimiento[], yo: string, deudas: readonly Deuda[], pagos: readonly PagoDeuda[],
  descartes: ReadonlySet<string>,
): SugerenciaDeuda[] {
  const porId = new Map(movs.map((m) => [m.id, m]));
  const usados = new Set(pagos.flatMap((p) => (p.movimiento ? [p.movimiento] : [])));
  const origenes = new Set(deudas.map((d) => d.movimiento));
  const salida: SugerenciaDeuda[] = [];
  for (const deuda of deudas) {
    const resta = saldo(deuda, pagos);
    const origen = porId.get(deuda.movimiento);
    if (resta <= 0 || !origen) continue;
    const desde = Date.parse(origen.fecha);
    for (const m of movs) {
      if (m.id === deuda.movimiento || origenes.has(m.id) || usados.has(m.id) || descartes.has(`${deuda.id}|${m.id}`)) continue;
      if (!cuenta(m) || m.moneda !== 'ARS' || tipoDe(m, yo) !== 'traspaso') continue;
      if (Date.parse(m.fecha) < desde || !coincide(centavosDe(m), resta)) continue;
      salida.push({ deuda, movimiento: m });
    }
  }
  return salida;
}
