import { app } from '../contexto';
import * as bd from '../db';
import { fechaYHora, nombreMes } from '../dom';
import { desdeActual } from '../logica';

export function periodoActual(ahora = new Date()): { desde: Date | null; texto: string } {
  const { desde, tipo } = desdeActual(bd.leer(app.db, 'conteo_desde'), bd.leer(app.db, 'reinicio_mensual'), ahora);
  const texto = tipo === 'conteo' ? `Desde el ${fechaYHora(desde as Date, { day: 'numeric', month: 'short' })}`
    : tipo === 'mes' ? nombreMes(ahora) : 'Todo el historial';
  return { desde, texto };
}
