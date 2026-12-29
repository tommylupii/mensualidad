import { alEmpezarDeCero } from './topes';
import { app, error, estado, guardando, persistir } from '../contexto';
import { restaurarDePapelera } from '../dbpapelera';
import * as bd from '../db';
import { $, crear, fechaYHora, plata } from '../dom';
import { claveDescripcion, cuenta, desdeConteo, esManual, etiquetaOperacion, reinicioMensual, tipoDe, tituloDe, TIPOS, type Tipo } from '../logica';
import { abrirManual } from './manual';
import { obtenerRegla } from '../dbreglas';
import { seccionDeuda, textoDeudaDe } from './deudas';
import { puedeSerAporte, seccionAporte, textoAporte } from './detalle-aporte';
import { abrirRevisionDe } from './revision';
import { abrirReglaEditor, resumenRegla } from './reglas';
import { textoMonto } from './fila';

const ROTULOS: Record<Tipo, string> = { gasto: 'Gasto', ingreso: 'Ingreso', traspaso: 'Traspaso' };

let editando = false;

export function abrirDetalle(id: string) {
  const hoja = $<HTMLDialogElement>('hoja');
  editando = false;
  hoja.dataset.id = id;
  pintar();
  if (!hoja.open) hoja.showModal();
}

export function iniciarDetalle() {
  const hoja = $<HTMLDialogElement>('hoja');
  hoja.addEventListener('click', (e) => { if (e.target === hoja) hoja.close(); });
  hoja.addEventListener('close', () => { delete hoja.dataset.id; });
}

export function repintarDetalle() {
  if ($<HTMLDialogElement>('hoja').open) pintar();
}

function pintar() {
  const hoja = $<HTMLDialogElement>('hoja');
  const todos = bd.listar(app.db);
  const m = todos.find((x) => x.id === hoja.dataset.id);
  if (!m) { hoja.close(); return; }
  const yo = bd.leer(app.db, 'usuario');
  const tipo = tipoDe(m, yo);
  const manual = esManual(m);
  const cambiar = (accion: () => void) => { guardando(accion); app.refrescar(); };

  const monto = textoMonto(m, yo);
  const importe = crear('p', monto.texto);
  importe.className = `hoja-monto ${monto.clase}`.trim();
  const cabecera = crear('div');
  cabecera.className = 'hoja-cabecera';
  const titulo = crear('h2', tituloDe(m));
  const fecha = crear('p', `${fechaYHora(new Date(m.fecha), { weekday: 'long', day: 'numeric', month: 'long' })} · ${etiquetaOperacion(m.operacion)}`);
  fecha.className = 'suave';
  cabecera.append(titulo, fecha, importe);

  if (!editando) {
    const datos = crear('dl');
    datos.className = 'detalle-datos';
    const fila = (rotulo: string, valor: string) => {
      const f = crear('div');
      f.append(crear('dt', rotulo), crear('dd', valor));
      datos.append(f);
    };
    fila('Tipo', ROTULOS[tipo]);
    if (tipo === 'gasto') fila('Categoría', bd.listarCategorias(app.db).find((c) => c.id === m.categoria)?.nombre ?? 'Sin categoría');
    const aporte = tipo === 'traspaso' ? textoAporte(m) : null;
    if (aporte) fila('Meta de ahorro', aporte);
    const deuda = textoDeudaDe(m);
    if (deuda) fila('Deuda', deuda);
    if (claveDescripcion(m.descripcion) && obtenerRegla(app.db, m.descripcion)) fila('Regla', resumenRegla(m.descripcion).replace(/^Regla: /, ''));
    const sugerir = tipo === 'traspaso' && puedeSerAporte(m, yo);
    const botones: Node[] = [];
    if (sugerir) {
      const aporte = crear('button', '¿Esto puede ser un aporte?');
      aporte.className = 'boton';
      aporte.onclick = () => abrirRevisionDe(m.id);
      botones.push(aporte);
    }
    const editar = crear('button', 'Editar');
    editar.className = sugerir ? 'boton secundario' : 'boton';
    editar.onclick = () => { editando = true; pintar(); };
    const desdeAca = cuenta(m) && desdeConteo(m.fecha, new Date(), reinicioMensual(bd.leer(app.db, 'reinicio_mensual'))) !== null;
    if (desdeAca) {
      const contar = crear('button', 'Empezar a contar desde acá');
      contar.className = 'boton secundario';
      contar.onclick = async () => {
        bd.escribir(app.db, 'conteo_desde', m.fecha);
        await persistir().catch(() => undefined);
        hoja.close();
        app.refrescar();
        estado('El Resumen cuenta desde ese movimiento.');
        alEmpezarDeCero();
      };
      botones.push(editar, contar);
    } else botones.push(editar);
    const cerrar = crear('button', 'Cerrar');
    cerrar.className = 'boton secundario';
    cerrar.onclick = () => hoja.close();
    hoja.replaceChildren(cabecera, datos, ...botones, cerrar);
    return;
  }

  const segmentos = crear('div');
  segmentos.className = 'segmentos';
  segmentos.setAttribute('role', 'group');
  segmentos.setAttribute('aria-label', 'Tipo de movimiento');
  for (const t of manual ? TIPOS.filter((x) => x !== 'traspaso') : TIPOS) {
    const b = crear('button', ROTULOS[t]);
    b.setAttribute('aria-pressed', String(t === tipo));
    b.onclick = () => cambiar(() => bd.clasificar(app.db, m.id, t));
    segmentos.append(b);
  }

  const partes: Node[] = [cabecera, crear('h3', 'Tipo'), segmentos];
  if (manual) {
    const cambiarDatos = crear('button', 'Cambiar monto, fecha o descripción');
    cambiarDatos.className = 'enlace';
    cambiarDatos.onclick = () => abrirManual(m);
    partes.push(cambiarDatos);
  }
  if (m.tipoUsuario && !manual) {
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
      b.onclick = () => cambiar(() => (valor === null ? bd.categorizar(app.db, m.id, null) : void bd.categorizarYRecordar(app.db, yo, [m.id], valor)));
      return b;
    };
    fichas.append(ficha('Sin categoría', null), ...nombres.map((c) => ficha(c.nombre, c.id)));
    partes.push(crear('h3', 'Categoría'), fichas);
  }

  if (tipo === 'traspaso') partes.push(...seccionAporte(m, cambiar));
  if (tipo === 'gasto') partes.push(...seccionDeuda(m));

  if (claveDescripcion(m.descripcion)) {
    const regla = crear('button', resumenRegla(m.descripcion));
    regla.className = 'enlace regla-enlace';
    regla.onclick = () => abrirReglaEditor(m.descripcion);
    partes.push(regla);
  }

  const eliminar = crear('button', 'Eliminar movimiento');
  eliminar.className = 'peligro';
  let seguro = false;
  eliminar.onclick = () => {
    if (!seguro) { seguro = true; eliminar.textContent = 'Tocá de nuevo para eliminarlo para siempre'; return; }
    guardando(() => bd.eliminarMovimiento(app.db, m.id));
    hoja.close();
    app.refrescar();
    estado('Movimiento eliminado.', {
      rotulo: 'Deshacer',
      alTocar: () => {
        if (!restaurarDePapelera(app.db, m.id)) return;
        void persistir().catch(error);
        app.refrescar();
        estado('Movimiento restaurado.');
      },
    });
  };
  partes.push(eliminar);

  const listo = crear('button', 'Listo');
  listo.className = 'boton secundario';
  listo.onclick = () => { editando = false; pintar(); };
  partes.push(listo);
  hoja.replaceChildren(...partes);
}
