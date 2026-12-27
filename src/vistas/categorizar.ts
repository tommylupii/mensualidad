import { app, guardando } from '../contexto';
import * as bd from '../db';
import * as rg from '../dbreglas';
import { $, crear, fechaYHora, plata } from '../dom';
import { claveDescripcion, etiquetaOperacion, iguales, pendientes, siguientePendiente, tituloDe, type Tipo } from '../logica';

interface Accion { texto: string; deshacer: () => void }

const omitidos = new Set<string>();
let ultima: Accion | null = null;
let aplicarIguales = true;
let recordar = true;
let totalInicial = 0;

export function abrirCategorizar() {
  omitidos.clear();
  ultima = null;
  aplicarIguales = true;
  recordar = true;
  totalInicial = pendientes(bd.listar(app.db), bd.leer(app.db, 'usuario')).length;
  const dialogo = $<HTMLDialogElement>('categorizar');
  pintar();
  if (!dialogo.open) dialogo.showModal();
}

export function iniciarCategorizar() {
  $<HTMLDialogElement>('categorizar').addEventListener('close', () => app.refrescar());
}

function pintar() {
  const dialogo = $<HTMLDialogElement>('categorizar');
  const yo = bd.leer(app.db, 'usuario');
  const todos = bd.listar(app.db);
  const m = siguientePendiente(todos, yo, omitidos);
  const quedan = pendientes(todos, yo).length;

  const cerrar = crear('button', 'Terminar');
  cerrar.onclick = () => dialogo.close();
  const barra = crear('div');
  barra.className = 'categorizar-barra';
  barra.append(crear('h2', 'Categorizar'), cerrar);

  const partes: Node[] = [barra];
  const total = Math.max(totalInicial, quedan);
  if (total > 1) {
    const avance = crear('progress') as HTMLProgressElement;
    avance.className = 'avance';
    avance.max = total;
    avance.value = total - quedan;
    avance.setAttribute('aria-label', `${total - quedan} de ${total} categorizados`);
    partes.push(avance);
  }

  if (!m) {
    const vacio = crear('p', quedan === 0 ? 'No quedan gastos sin categoría.' : 'Salteaste el resto de los gastos sin categoría.');
    vacio.className = 'vacio';
    partes.push(vacio);
  } else {
    const similares = iguales(todos, yo, m);
    const lote = aplicarIguales ? similares : [];
    const ids = [m.id, ...lote.map((o) => o.id)];
    const previos = new Map(ids.map((id) => [id, todos.find((x) => x.id === id)!.tipoUsuario]));

    const registrar = (texto: string, deshacer: () => void) => { ultima = { texto, deshacer }; };
    const clave = claveDescripcion(m.descripcion);
    const aplicarCategoria = (id: string, nombre: string) => {
      const previa = clave ? rg.obtenerRegla(app.db, m.descripcion) : null;
      const crearRegla = recordar && clave !== '';
      guardando(() => {
        bd.categorizarVarios(app.db, ids, id);
        if (crearRegla) rg.guardarRegla(app.db, m.descripcion, { categoria: id });
      });
      registrar(`${nombre}${ids.length > 1 ? ` · ${ids.length} gastos` : ''}${crearRegla ? ' · regla guardada' : ''}`, () => {
        bd.categorizarVarios(app.db, ids, null);
        if (crearRegla) rg.restablecerRegla(app.db, clave, previa);
      });
    };
    const aplicarTipo = (tipo: Tipo) => {
      guardando(() => ids.forEach((id) => bd.clasificar(app.db, id, tipo)));
      registrar(`Marcado como ${tipo}${ids.length > 1 ? ` · ${ids.length} movimientos` : ''}`,
        () => ids.forEach((id) => bd.clasificar(app.db, id, previos.get(id) ?? null)));
    };
    const luego = () => { app.refrescar(); pintar(); };

    const tarjeta = crear('section');
    tarjeta.className = 'tarjeta categorizar-tarjeta';
    const monto = crear('p', `−${plata(m.monto - m.devuelto, m.moneda)}`);
    monto.className = 'hoja-monto';
    const fecha = crear('p', `${fechaYHora(new Date(m.fecha), { weekday: 'long', day: 'numeric', month: 'long' })} · ${etiquetaOperacion(m.operacion)}`);
    fecha.className = 'suave';
    tarjeta.append(crear('small', `${quedan} ${quedan === 1 ? 'gasto sin categoría' : 'gastos sin categoría'}`), crear('h2', tituloDe(m)), fecha, monto);
    partes.push(tarjeta);

    if (similares.length) {
      const total = similares.reduce((s, o) => s + o.monto - o.devuelto, 0);
      const fila = crear('label');
      fila.className = 'tarjeta fila';
      const check = document.createElement('input');
      check.type = 'checkbox';
      check.checked = aplicarIguales;
      check.onchange = () => { aplicarIguales = check.checked; pintar(); };
      fila.append(
        crear('span', `Aplicar también a ${similares.length} ${similares.length === 1 ? 'gasto igual' : 'gastos iguales'} (${plata(total, m.moneda)})`),
        check,
      );
      partes.push(fila);
    }

    if (clave) {
      const fila = crear('label');
      fila.className = 'tarjeta fila recordar';
      const check = document.createElement('input');
      check.type = 'checkbox';
      check.checked = recordar;
      check.onchange = () => { recordar = check.checked; };
      fila.append(crear('span', `Recordar para los próximos gastos de «${m.descripcion.trim()}»`), check);
      partes.push(fila);
    }

    const nombres = bd.listarCategorias(app.db);
    const fichas = crear('div');
    fichas.className = 'fichas envuelta';
    for (const c of nombres) {
      const b = crear('button', c.nombre);
      b.className = 'ficha';
      b.onclick = () => { aplicarCategoria(c.id, c.nombre); luego(); };
      fichas.append(b);
    }
    partes.push(crear('h3', 'Elegí una categoría'), fichas);

    const saltar = crear('button', 'Saltar');
    saltar.onclick = () => { omitidos.add(m.id); ultima = null; pintar(); };
    const traspaso = crear('button', 'Es un traspaso');
    traspaso.onclick = () => { aplicarTipo('traspaso'); luego(); };
    const ingreso = crear('button', 'Es un ingreso');
    ingreso.onclick = () => { aplicarTipo('ingreso'); luego(); };
    const otras = crear('div');
    otras.className = 'categorizar-otras';
    otras.append(saltar, traspaso, ingreso);
    partes.push(otras);
  }

  if (ultima) {
    const hecho = ultima;
    const aviso = crear('div');
    aviso.className = 'deshacer';
    aviso.setAttribute('role', 'status');
    const deshacer = crear('button', 'Deshacer');
    deshacer.onclick = () => { guardando(hecho.deshacer); ultima = null; app.refrescar(); pintar(); };
    aviso.append(crear('span', hecho.texto), deshacer);
    partes.push(aviso);
  }
  dialogo.replaceChildren(...partes);
}
