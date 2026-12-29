import { diasEntre, type Frecuencia } from './metas';

export type EstadoAhorro = 'al_dia' | 'pendiente' | 'atrasado';

export interface Ahorro { id: string; nombre: string; centavos: number; frecuencia: Frecuencia; inicio: string }
export interface Marca { id: string; ahorro: string; fecha: string; centavos: number }

export interface AvanceAhorro {
  periodos: number;
  debido: number;
  ahorrado: number;
  falta: number;
  adelanto: number;
  cuotasFaltan: number;
  estado: EstadoAhorro;
}

const lunesDe = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7));

export function periodosDesde(inicio: Date, hoy: Date, frecuencia: Frecuencia): number {
  if (diasEntre(inicio, hoy) < 0) return 0;
  if (frecuencia === 'dia') return diasEntre(inicio, hoy) + 1;
  if (frecuencia === 'semana') return diasEntre(lunesDe(inicio), lunesDe(hoy)) / 7 + 1;
  return (hoy.getFullYear() - inicio.getFullYear()) * 12 + hoy.getMonth() - inicio.getMonth() + 1;
}

export function avanceAhorro(plan: Ahorro, inicio: Date, marcas: readonly Marca[], hoy: Date): AvanceAhorro {
  const periodos = periodosDesde(inicio, hoy, plan.frecuencia);
  const debido = periodos * plan.centavos;
  const ahorrado = marcas.filter((m) => m.ahorro === plan.id).reduce((s, m) => s + m.centavos, 0);
  const falta = Math.max(0, debido - ahorrado);
  const estado: EstadoAhorro = falta === 0 ? 'al_dia' : falta <= plan.centavos ? 'pendiente' : 'atrasado';
  return {
    periodos, debido, ahorrado, falta, adelanto: Math.max(0, ahorrado - debido),
    cuotasFaltan: Math.ceil(falta / plan.centavos), estado,
  };
}
