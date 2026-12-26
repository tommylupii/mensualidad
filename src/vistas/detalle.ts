import { app, guardando } from '../contexto';
import * as bd from '../db';
import { $, crear, fechaYHora, plata } from '../dom';
import { etiquetaOperacion, iguales, tipoDe, tituloDe, TIPOS, type Tipo } from '../logica';
import { candidatosAhora, seccionAporte } from './detalle-aporte';
import { textoMonto } from './fila';

const ROTULOS: Record<Tipo, string> = { gasto: 'Gasto', ingreso: 'Ingreso', traspaso: 'Traspaso' };

export function abrirDetalle(id: string, revision = false) {
  const hoja = $<HTMLDialogElement>('hoja');
  hoja.dataset.id = id;
  if (revision) hoja.dataset.revision = '1'; else delete hoja.dataset.revision;
  pintar();
  if (!hoja.open) hoja.showModal();
}

export function iniciarDetalle() {
  const hoja = $<HTMLDialogElement>('hoja');
  hoja.addEventListener('click', (e) => { if (e.target === hoja) hoja.close(); });
  hoja.addEventListener('close', () => { delete hoja.dataset.id; delete hoja.dataset.revision; });
}

export function repintarDetalle() {
  if ($<HTMLDialogElement>('hoja').open) pintar();
}

function avanzar() {
  const hoja = $<HTMLDialogElement>('hoja');
  const siguiente = candidatosAhora()[0];
  if (!siguiente) { hoja.close(); return; }
  hoja.dataset.id = siguiente.movimiento.id;
  pintar();
}

function pintar() {
  const hoja = $<HTMLDialogElement>('hoja');
  const todos = bd.listar(app.db);
  const m = todos.find((x) => x.id === hoja.dataset.id);
  if (!m) { hoja.close(); return; }
  const yo = bd.leer(app.db, 'usuario');
  const tipo = tipoDe(m, yo);
  const cambiar = (accion: () => void) => { guardando(accion); app.refrescar(); };
  const resolver = (accion: () => void) => { cambiar(accion); if (hoja.dataset.revision) avanzar(); };

  const monto = textoMonto(m, yo);
  const importe = crear('p', monto.texto);
  importe.className = `hoja-monto ${monto.clase}`.trim();
  const cabecera = crear('div');
  cabecera.className = 'hoja-cabecera';
  const titulo = crear('h2', tituloDe(m));
  const fecha = crear('p', `${fechaYHora(new Date(m.fecha), { weekday: 'long', day: 'numeric', month: 'long' })} · ${etiquetaOperacion(m.operacion)}`);
  fecha.className = 'suave';
  cabecera.append(titulo, fecha, importe);

  const segmentos = crear('div');
  segmentos.className = 'segmentos';
  segmentos.setAttribute('role', 'group');
  segmentos.setAttribute('aria-label', 'Tipo de movimiento');
  for (const t of TIPOS) {
    const b = crear('button', ROTULOS[t]);
    b.setAttribute('aria-pressed', String(t === tipo));
    b.onclick = () => cambiar(() => bd.clasificar(app.db, m.id, t));
    segmentos.append(b);
  }

  const partes: Node[] = [cabecera, crear('h3', 'Tipo'), segmentos];
  if (m.tipoUsuario) {
    const auto = crear('button', 'Volver al tipo automático');
    auto.className = 'enlace';
    auto.onclick = () => cambiar(() => bd.clasificar(app.db, m.id, null));
    partes.push(auto);
  }

  if (tipo === 'gasto') {
    const fichas = crear('div');
    fichas.className = 'fichas envuelta';
    const nombres = bd.listarCategorias(app.db);
    const ficha = (texto: string, valor: string | null) => {
      const b = crear('button', texto);
      b.className = 'ficha';
      b.setAttribute('aria-pressed', String(valor === m.categoria || (valor === null && !m.categoria)));
      b.onclick = () => cambiar(() => bd.categorizar(app.db, m.id, valor));
      return b;
    };
    fichas.append(ficha('Sin categoría', null), ...nombres.map((c) => ficha(c.nombre, c.id)));
    partes.push(crear('h3', 'Categoría'), fichas);

    const parecidos = m.categoria ? iguales(todos, yo, m) : [];
    if (parecidos.length) {
      const total = parecidos.reduce((s, o) => s + o.monto - o.devuelto, 0);
      const aplicar = crear('button', `Aplicar también a ${parecidos.length} ${parecidos.length === 1 ? 'gasto igual' : 'gastos iguales'} (${plata(total, m.moneda)})`);
      aplicar.className = 'boton';
      aplicar.onclick = () => cambiar(() => bd.categorizarVarios(app.db, parecidos.map((o) => o.id), m.categoria));
      partes.push(aplicar);
    }
  }

  if (tipo === 'traspaso') partes.push(...seccionAporte(m, yo, cambiar, resolver));

  const listo = crear('button', 'Listo');
  listo.className = 'boton secundario';
  listo.onclick = () => hoja.close();
  partes.push(listo);
  hoja.replaceChildren(...partes);
}
