import type { Database } from 'sql.js';
import { $ } from './dom';
import { guardarArchivo } from './almacen';

export const app = {
  db: undefined as unknown as Database,
  ocupado: false,
  refrescar: () => {},
  irA: (_vista: string) => {},
};

export const persistir = () => guardarArchivo(app.db.export());

const DURACION_ESTADO = 8000;
let temporizador: ReturnType<typeof setTimeout> | undefined;

export const limpiarEstado = () => {
  clearTimeout(temporizador);
  $('estado').textContent = '';
};

export const estado = (texto: string) => {
  clearTimeout(temporizador);
  $('estado').textContent = texto;
  if (texto && texto !== 'Sincronizando…') temporizador = setTimeout(limpiarEstado, DURACION_ESTADO);
};

export const error = (e: unknown) => estado(
  e instanceof TypeError ? 'No se pudo conectar. Revisá tu internet e intentá de nuevo.'
    : e instanceof Error ? e.message : String(e));

export const guardando = (accion: () => void) => {
  try { accion(); } catch (e) { error(e); return; }
  void persistir().catch(error);
};
