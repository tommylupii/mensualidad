import { cuenta, tipoDe, type Movimiento } from './logica';
import { avanceMeta, diasEntre, fechaATexto, parseFecha, type Aporte, type Meta } from './metas';

export interface Sugerencia { meta: Meta; aporte: Aporte | null }
export interface Candidato { movimiento: Movimiento; sugerencias: Sugerencia[] }

export const MARGEN = 0.05;

export const coincide = (centavos: number, cuota: number | null): boolean =>
  cuota !== null && cuota > 0 && Math.abs(centavos - cuota) <= cuota * MARGEN;

export const centavosDe = (m: Movimiento): number => Math.round((m.monto - m.devuelto) * 100);

type Cuotas = ReadonlyMap<string, number | null>;

function sugerir(
  m: Movimiento, yo: string, metas: readonly Meta[], aportes: readonly Aporte[],
  descartados: ReadonlySet<string>, cuotas: Cuotas,
): Sugerencia[] {
  if (!cuenta(m) || m.moneda !== 'ARS' || tipoDe(m, yo) !== 'traspaso') return [];
  if (descartados.has(m.id) || aportes.some((a) => a.movimiento === m.id)) return [];
  const centavos = centavosDe(m);
  const fecha = new Date(m.fecha);
  if (centavos <= 0 || Number.isNaN(fecha.getTime())) return [];
  const dia = fechaATexto(fecha);
  const salida: Sugerencia[] = [];
  for (const meta of metas) {
    const inicio = parseFecha(meta.inicio);
    if (!inicio || diasEntre(inicio, fecha) < 0) continue;
    const cargado = aportes.find((a) => a.meta === meta.id && a.movimiento === null && a.fecha === dia && coincide(centavos, a.centavos));
    if (cargado) salida.push({ meta, aporte: cargado });
    else if (coincide(centavos, cuotas.get(meta.id) ?? null)) salida.push({ meta, aporte: null });
  }
  return salida;
}

const cuotasDe = (metas: readonly Meta[], aportes: readonly Aporte[], hoy: Date): Cuotas =>
  new Map(metas.map((meta) => [meta.id, avanceMeta(meta, aportes, hoy).cuota]));

export function sugerenciasDe(
  m: Movimiento, yo: string, metas: readonly Meta[], aportes: readonly Aporte[],
  descartados: ReadonlySet<string>, hoy: Date,
): Sugerencia[] {
  return sugerir(m, yo, metas, aportes, descartados, cuotasDe(metas, aportes, hoy));
}

export function candidatos(
  movs: readonly Movimiento[], yo: string, metas: readonly Meta[], aportes: readonly Aporte[],
  descartados: ReadonlySet<string>, hoy: Date,
): Candidato[] {
  if (metas.length === 0) return [];
  const cuotas = cuotasDe(metas, aportes, hoy);
  const salida: Candidato[] = [];
  for (const movimiento of movs) {
    const sugerencias = sugerir(movimiento, yo, metas, aportes, descartados, cuotas);
    if (sugerencias.length) salida.push({ movimiento, sugerencias });
  }
  return salida;
}
