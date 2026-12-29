import { app, persistir } from '../contexto';
import * as bd from '../db';
import { $, crear, plata } from '../dom';
import { accionTopesDelMes, claveMes, reinicioMensual } from '../logica';

type Motivo = 'cero' | 'mes';

const TEXTO: Record<Motivo, string> = {
  cero: 'Empezaste de cero. Tocá ✓ para seguir con un tope o ✗ para sacarlo.',
  mes: 'Empezó un mes nuevo. Tocá ✓ para seguir con un tope o ✗ para sacarlo.',
};

const preguntar = () => bd.leer(app.db, 'preguntar_topes') !== '0';

function abrirPregunta(motivo: Motivo) {
  const topes = bd.listarTopes(app.db);
  const nombres = new Map(bd.listarCategorias(app.db).map((c) => [c.id, c.nombre]));
  const filas = [...topes].filter(([id]) => nombres.has(id)).sort((a, b) => nombres.get(a[0])!.localeCompare(nombres.get(b[0])!, 'es'));
  if (!filas.length) return;
  const hoja = $<HTMLDialogElement>('hoja-topes');
  const sacar = new Set<string>();

  const lista = crear('ul');
  lista.className = 'grupo';
  for (const [id, centavos] of filas) {
    const nombre = nombres.get(id)!;
    const li = crear('li');
    li.className = 'fila tope-decision';
    const texto = crear('span');
    texto.append(crear('strong', nombre), crear('small', plata(centavos / 100, 'ARS')));
    texto.className = 'tope-texto';
    const quedar = crear('button', '✓');
    quedar.className = 'decision quedar';
    quedar.setAttribute('aria-label', `Seguir con el tope de ${nombre}`);
    const quitar = crear('button', '✗');
    quitar.className = 'decision quitar';
    quitar.setAttribute('aria-label', `Sacar el tope de ${nombre}`);
    const marcar = () => {
      quedar.setAttribute('aria-pressed', String(!sacar.has(id)));
      quitar.setAttribute('aria-pressed', String(sacar.has(id)));
    };
    quedar.onclick = () => { sacar.delete(id); marcar(); };
    quitar.onclick = () => { sacar.add(id); marcar(); };
    marcar();
    li.append(texto, quedar, quitar);
    lista.append(li);
  }

  const recordar = document.createElement('input');
  recordar.type = 'checkbox';
  const casilla = crear('label');
  casilla.className = 'fila tarjeta casilla-topes';
  casilla.append(crear('span', 'No volver a preguntar'), recordar);
  const grupo = crear('div');
  grupo.className = 'grupo';
  grupo.append(casilla);
  const aviso = crear('small', 'Podés volver a prender la pregunta en Ajustes.');
  aviso.className = 'suave';

  const listo = crear('button', 'Listo');
  listo.className = 'boton';
  listo.onclick = async () => {
    for (const id of sacar) bd.fijarTope(app.db, id, null);
    if (recordar.checked) bd.escribir(app.db, 'preguntar_topes', '0');
    await persistir().catch(() => undefined);
    hoja.close();
    app.refrescar();
  };

  const texto = crear('p', TEXTO[motivo]);
  texto.className = 'suave';
  hoja.replaceChildren(crear('h2', '¿Seguís con tus topes?'), texto, lista, grupo, aviso, listo);
  if (!hoja.open) hoja.showModal();
}

export function alEmpezarDeCero() {
  if (preguntar()) abrirPregunta('cero');
}

export async function revisarMesNuevo() {
  if (document.querySelector('dialog[open]')) return;
  const ahora = new Date();
  const accion = accionTopesDelMes(
    bd.leer(app.db, 'topes_mes'), ahora, reinicioMensual(bd.leer(app.db, 'reinicio_mensual')),
    bd.listarTopes(app.db).size > 0, preguntar(),
  );
  if (accion === 'nada') return;
  bd.escribir(app.db, 'topes_mes', claveMes(ahora));
  await persistir().catch(() => undefined);
  if (accion === 'preguntar') abrirPregunta('mes');
}

export function iniciarTopes() {
  const hoja = $<HTMLDialogElement>('hoja-topes');
  hoja.addEventListener('click', (e) => { if (e.target === hoja) hoja.close(); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void revisarMesNuevo(); });
}
