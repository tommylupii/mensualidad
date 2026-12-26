import { app, error, estado, persistir } from './contexto';
import * as bd from './db';
import { $ } from './dom';
import { buscarMovimientos, desdeCuando } from './mp';
import { abrirDetalle } from './vistas/detalle';
import { candidatosAhora } from './vistas/detalle-aporte';

const ESPERA_AL_VOLVER = 60_000;
let ultimaVez = 0;

export async function sincronizarAlVolver() {
  if (document.visibilityState !== 'visible') return;
  if (!bd.leer(app.db, 'token') || app.ocupado) return;
  if (Date.now() - ultimaVez < ESPERA_AL_VOLVER) return;
  await sincronizar();
}

export async function sincronizar() {
  const token = bd.leer(app.db, 'token');
  if (!token) { estado('Cargá tu token en Ajustes.'); app.irA('ajustes'); return; }
  if (app.ocupado) return;
  app.ocupado = true;
  $('sincronizar').classList.add('girando');
  estado('Sincronizando…');
  try {
    const inicio = new Date();
    const movs = await buscarMovimientos(token, bd.leer(app.db, 'usuario'), desdeCuando(bd.leer(app.db, 'ultima')), inicio);
    if (bd.leer(app.db, 'token') !== token) return;
    const conocidos = new Set(candidatosAhora().map((c) => c.movimiento.id));
    bd.guardar(app.db, movs);
    bd.escribir(app.db, 'ultima', inicio.toISOString());
    await persistir();
    ultimaVez = Date.now();
    app.refrescar();
    estado(`Sincronizado: ${movs.length} movimientos revisados.`);
    const nuevo = candidatosAhora().find((c) => !conocidos.has(c.movimiento.id));
    if (nuevo && !$<HTMLDialogElement>('hoja').open && !document.querySelector('dialog[open]')) abrirDetalle(nuevo.movimiento.id, true);
  } catch (e) {
    error(e);
  } finally {
    app.ocupado = false;
    $('sincronizar').classList.remove('girando');
  }
}
