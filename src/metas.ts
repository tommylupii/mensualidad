export type Frecuencia = 'dia' | 'semana' | 'mes';
export type EstadoMeta = 'cumplida' | 'al_dia' | 'atrasada' | 'vencida';

export const FRECUENCIAS: Frecuencia[] = ['dia', 'semana', 'mes'];

export interface Meta {
  id: string;
  nombre: string;
  centavos: number;
  inicio: string;
  fin: string;
  frecuencia: Frecuencia;
  inflacion: number | null;
}

export interface Aporte { id: string; meta: string; fecha: string; centavos: number; movimiento: string | null }

export type Cuotas = Record<Frecuencia, number>;

export interface AvanceMeta {
  objetivo: number;
  aportado: number;
  falta: number;
  porcentaje: number;
  estado: EstadoMeta;
  cuotas: Cuotas | null;
  cuota: number | null;
}

const DIA = 86_400_000;
const DIAS_POR_MES = 30.4375;

export function parseFecha(texto: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return d.getFullYear() === Number(m[1]) && d.getMonth() === Number(m[2]) - 1 && d.getDate() === Number(m[3]) ? d : null;
}

export const fechaATexto = (d: Date): string =>
  `${String(d.getFullYear()).padStart(4, '0')}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const diaDe = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

export const diasEntre = (desde: Date, hasta: Date): number =>
  Math.round((diaDe(hasta).getTime() - diaDe(desde).getTime()) / DIA);

function sumarMeses(d: Date, n: number): Date {
  const x = new Date(d.getFullYear(), d.getMonth() + n, 1);
  const ultimo = new Date(x.getFullYear(), x.getMonth() + 1, 0).getDate();
  x.setDate(Math.min(d.getDate(), ultimo));
  return x;
}

export function mesesEntre(desde: Date, hasta: Date): number {
  const d = diaDe(desde);
  const h = diaDe(hasta);
  if (h.getTime() <= d.getTime()) return 0;
  let m = (h.getFullYear() - d.getFullYear()) * 12 + h.getMonth() - d.getMonth();
  while (m > 0 && sumarMeses(d, m).getTime() > h.getTime()) m--;
  return sumarMeses(d, m).getTime() < h.getTime() ? m + 1 : m;
}

export function periodos(hoy: Date, fin: Date, frecuencia: Frecuencia): number {
  const dias = diasEntre(hoy, fin);
  if (dias <= 0) return 0;
  if (frecuencia === 'dia') return dias;
  if (frecuencia === 'semana') return Math.ceil(dias / 7);
  return mesesEntre(hoy, fin);
}

export function cuotas(falta: number, hoy: Date, fin: Date): Cuotas | null {
  if (diasEntre(hoy, fin) <= 0 || falta <= 0) return null;
  const por = (f: Frecuencia) => Math.ceil(falta / periodos(hoy, fin, f));
  return { dia: por('dia'), semana: por('semana'), mes: por('mes') };
}

export function objetivoEfectivo(meta: Meta): number {
  const inicio = parseFecha(meta.inicio);
  const fin = parseFecha(meta.fin);
  if (!meta.inflacion || !inicio || !fin) return meta.centavos;
  const meses = Math.max(diasEntre(inicio, fin), 0) / DIAS_POR_MES;
  return Math.round(meta.centavos * Math.pow(1 + meta.inflacion / 100, meses));
}

export function avanceMeta(meta: Meta, aportes: readonly Aporte[], hoy: Date): AvanceMeta {
  const objetivo = objetivoEfectivo(meta);
  const aportado = aportes.reduce((s, a) => (a.meta === meta.id ? s + a.centavos : s), 0);
  const falta = Math.max(objetivo - aportado, 0);
  const porcentaje = objetivo > 0 ? (aportado / objetivo) * 100 : 0;
  const inicio = parseFecha(meta.inicio);
  const fin = parseFecha(meta.fin);
  let estado: EstadoMeta;
  if (aportado >= objetivo) estado = 'cumplida';
  else if (!fin || diasEntre(hoy, fin) < 0) estado = 'vencida';
  else {
    const total = inicio ? diasEntre(inicio, fin) : 0;
    const pasados = inicio ? Math.min(Math.max(diasEntre(inicio, hoy), 0), total) : 0;
    const esperado = total > 0 ? (objetivo * pasados) / total : 0;
    estado = aportado >= esperado ? 'al_dia' : 'atrasada';
  }
  const calculadas = estado === 'al_dia' || estado === 'atrasada' ? cuotas(falta, hoy, fin as Date) : null;
  return { objetivo, aportado, falta, porcentaje, estado, cuotas: calculadas, cuota: calculadas ? calculadas[meta.frecuencia] : null };
}

export function leerPorcentaje(texto: string): number {
  const t = texto.trim().replace(/\s*%$/, '').replace(',', '.');
  if (!t) return 0;
  return /^\d+(\.\d+)?$/.test(t) ? Number(t) : NaN;
}

export function totalMetas(metas: readonly Meta[], aportes: readonly Aporte[], hoy: Date) {
  let aportado = 0;
  let objetivo = 0;
  for (const meta of metas) {
    const a = avanceMeta(meta, aportes, hoy);
    aportado += Math.min(a.aportado, a.objetivo);
    objetivo += a.objetivo;
  }
  const porcentaje = objetivo > 0 ? (aportado / objetivo) * 100 : 0;
  return { cantidad: metas.length, aportado, objetivo, porcentaje };
}
