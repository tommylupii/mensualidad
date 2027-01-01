import type { Database } from 'sql.js';
import { $ } from './dom';
import { guardarArchivo, guardarBoveda, quitarBoveda } from './almacen';
import { abrirSellado, sellar, type Boveda, type Cabecera } from './cifrado';

export const app = {
  db: undefined as unknown as Database,
  ocupado: false,
  refrescar: () => {},
  irA: (_vista: string) => {},
};

export interface Cofre { cabecera: Cabecera; clave: CryptoKey }

let cofre: Cofre | undefined;
let cola: Promise<unknown> = Promise.resolve();

const enCola = <T>(tarea: () => Promise<T>): Promise<T> => {
  const turno = cola.then(tarea);
  cola = turno.catch(() => undefined);
  return turno;
};

export const cifrado = () => !!cofre;
export const usarCofre = (nuevo: Cofre) => { cofre = nuevo; };

const empaquetar = async ({ cabecera, clave }: Cofre, bytes: Uint8Array<ArrayBuffer>): Promise<Boveda> =>
  ({ ...cabecera, contenido: await sellar(clave, bytes) });

export const persistir = () => {
  const bytes = app.db.export() as Uint8Array<ArrayBuffer>;
  return enCola(async () => {
    if (cofre) await guardarBoveda(await empaquetar(cofre, bytes));
    else await guardarArchivo(bytes);
  });
};

export const activarCofre = (nuevo: Cofre) => {
  const bytes = app.db.export() as Uint8Array<ArrayBuffer>;
  return enCola(async () => {
    const boveda = await empaquetar(nuevo, bytes);
    const vuelta = await abrirSellado(nuevo.clave, boveda.contenido);
    if (vuelta.length !== bytes.length || vuelta.some((b, i) => b !== bytes[i])) throw new Error('No se pudo cifrar. Tus datos no se tocaron.');
    await guardarBoveda(boveda);
    cofre = nuevo;
  });
};

export const desactivarCofre = () => {
  const bytes = app.db.export();
  return enCola(async () => {
    await quitarBoveda(bytes);
    cofre = undefined;
  });
};

const DURACION_ESTADO = 8000;
let temporizador: ReturnType<typeof setTimeout> | undefined;

export interface AccionEstado { rotulo: string; alTocar: () => void }

const mostrarAccion = (accion?: AccionEstado) => {
  const boton = $<HTMLButtonElement>('estado-accion');
  boton.hidden = !accion;
  boton.textContent = accion?.rotulo ?? '';
  boton.onclick = accion ? () => { limpiarEstado(); accion.alTocar(); } : null;
};

export const limpiarEstado = () => {
  clearTimeout(temporizador);
  $('estado').textContent = '';
  mostrarAccion();
};

export const estado = (texto: string, accion?: AccionEstado) => {
  clearTimeout(temporizador);
  $('estado').textContent = texto;
  mostrarAccion(accion);
  if (texto && texto !== 'Sincronizando…') temporizador = setTimeout(limpiarEstado, DURACION_ESTADO);
};

export const error = (e: unknown) => estado(
  e instanceof TypeError ? 'No se pudo conectar. Revisá tu internet e intentá de nuevo.'
    : e instanceof Error ? e.message : String(e));

export const guardando = (accion: () => void) => {
  try { accion(); } catch (e) { error(e); return; }
  void persistir().catch(error);
};
