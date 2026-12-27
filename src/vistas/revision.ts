import { app, guardando } from '../contexto';
import * as bd from '../db';
import * as dm from '../dbmetas';
import { $, crear, fechaYHora } from '../dom';
import { sugerenciasDe } from '../aportes';
import { avanceMeta, fechaATexto } from '../metas';
import { tituloDe } from '../logica';
import { candidatosAhora } from './detalle-aporte';
import { textoMonto } from './fila';

interface Pendiente { id: string; sugeridas: Set<string> }

let cola: Pendiente[] = [];
let posicion = 0;

export function abrirRevision() {
  const hoja = $<HTMLDialogElement>('hoja-revision');
  cola = candidatosAhora().map((c) => ({ id: c.movimiento.id, sugeridas: new Set(c.sugerencias.map((s) => s.meta.id)) }));
  posicion = 0;
  if (cola.length === 0) return;
  pintar();
  if (!hoja.open) hoja.showModal();
}

export function abrirRevisionDe(id: string) {
  const hoja = $<HTMLDialogElement>('hoja-revision');
  const sugeridas = candidatosAhora().find((c) => c.movimiento.id === id)?.sugerencias.map((s) => s.meta.id) ?? [];
  cola = [{ id, sugeridas: new Set(sugeridas) }];
  posicion = 0;
  pintar();
  if (!hoja.open) hoja.showModal();
}

export function iniciarRevision() {
  const hoja = $<HTMLDialogElement>('hoja-revision');
  hoja.addEventListener('click', (e) => { if (e.target === hoja) hoja.close(); });
}

function seguir() {
  posicion += 1;
  if (posicion >= cola.length) { $<HTMLDialogElement>('hoja-revision').close(); return; }
  pintar();
}

function pintar() {
  const hoja = $<HTMLDialogElement>('hoja-revision');
  const yo = bd.leer(app.db, 'usuario');
  const todos = bd.listar(app.db);
  const actual = cola[posicion];
  const m = todos.find((x) => x.id === actual.id);
  if (!m || dm.listarAportes(app.db).some((a) => a.movimiento === m.id) || dm.listarDescartes(app.db).has(m.id)) { seguir(); return; }

  const hoy = new Date();
  const metas = dm.listarMetas(app.db);
  const aportes = dm.listarAportes(app.db);
  const vinculables = new Map(sugerenciasDe(m, yo, metas, aportes, dm.listarDescartes(app.db), hoy).map((s) => [s.meta.id, s]));
  const opciones = metas
    .filter((meta) => {
      const estado = avanceMeta(meta, aportes, hoy).estado;
      return actual.sugeridas.has(meta.id) || estado === 'al_dia' || estado === 'atrasada';
    })
    .sort((a, b) => Number(actual.sugeridas.has(b.id)) - Number(actual.sugeridas.has(a.id)));

  const cerrar = crear('button', '×');
  cerrar.className = 'revision-cerrar';
  cerrar.setAttribute('aria-label', 'Cerrar');
  cerrar.onclick = () => hoja.close();

  const partes: Node[] = [cerrar];
  if (cola.length > 1) {
    const cuenta = crear('p', `${posicion + 1} de ${cola.length}`);
    cuenta.className = 'suave revision-cuenta';
    partes.push(cuenta);
  }
  const monto = textoMonto(m, yo);
  const importe = crear('p', monto.texto);
  importe.className = `hoja-monto ${monto.clase}`.trim();
  const fecha = crear('p', fechaYHora(new Date(m.fecha), { weekday: 'long', day: 'numeric', month: 'long' }));
  fecha.className = 'suave';
  const cabecera = crear('div');
  cabecera.className = 'hoja-cabecera';
  cabecera.append(crear('h2', tituloDe(m)), fecha, importe);
  partes.push(cabecera, crear('h3', '¿Fue un aporte? Elegí la meta'));

  const resolver = (accion: () => void) => { guardando(accion); app.refrescar(); seguir(); };
  for (const meta of opciones) {
    const b = crear('button', actual.sugeridas.has(meta.id) ? `${meta.nombre} · coincide` : meta.nombre);
    b.className = 'boton';
    b.onclick = () => resolver(() => {
      const previo = vinculables.get(meta.id)?.aporte;
      if (previo) dm.vincularAporte(app.db, previo.id, m.id);
      else dm.registrarAporte(app.db, meta.id, Math.round((m.monto - m.devuelto) * 100), fechaATexto(new Date(m.fecha)), m.id);
    });
    partes.push(b);
  }

  const no = crear('button', 'No fue un aporte');
  no.className = 'enlace revision-no';
  no.onclick = () => resolver(() => dm.descartarMovimiento(app.db, m.id));
  partes.push(no);
  hoja.replaceChildren(...partes);
}
