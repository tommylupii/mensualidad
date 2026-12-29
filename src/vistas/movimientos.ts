import { app } from '../contexto';
import * as bd from '../db';
import { $, crear, crearVacio, etiquetaDia, nombreMes, plataCorta } from '../dom';
import { agruparPorDia, coincideCategoria, coincideTexto, cuenta, enRango, mesDe, SIN_CATEGORIA, tipoDe, totales, type Movimiento } from '../logica';
import { abrirDetalle } from './detalle';
import { periodoActual } from './periodo';
import { filaMovimiento } from './fila';

type Filtro = 'todos' | 'gasto' | 'ingreso' | 'traspaso';

type Alcance = 'actual' | 'mes' | 'fechas' | 'todo';

const LIMITE = 300;

const estado: { mes: string; filtro: Filtro; texto: string; categoria: string | null; alcance: Alcance | null; desde: string; hasta: string } = {
  mes: mesDe(new Date().toISOString()), filtro: 'todos', texto: '', categoria: null, alcance: null, desde: '', hasta: '',
};

const hayBusqueda = () => estado.texto.trim() !== '' || estado.categoria !== null || estado.desde !== '' || estado.hasta !== '';

const hayFiltros = () => hayBusqueda() || estado.filtro !== 'todos';

function alcanceActual(): Alcance {
  if (estado.alcance) return estado.alcance;
  if (estado.desde || estado.hasta) return 'fechas';
  return hayBusqueda() ? 'todo' : 'actual';
}

function limpiarBusqueda() {
  Object.assign(estado, { texto: '', filtro: 'todos', categoria: null, alcance: null, desde: '', hasta: '' });
  $<HTMLInputElement>('buscar').value = '';
}

const fechaCorta = (iso: string) => {
  const [a, m, d] = iso.split('-').map(Number);
  return new Date(a, m - 1, d).toLocaleDateString('es-AR', { day: 'numeric', month: 'short', year: 'numeric' });
};

function textoAlcance(): string {
  const alcance = alcanceActual();
  if (alcance === 'actual') return `Período actual · ${periodoActual().texto}`;
  if (alcance === 'mes') return 'Un mes del calendario';
  if (alcance === 'todo') return 'Todo el historial';
  if (estado.desde && estado.hasta) return `Del ${fechaCorta(estado.desde)} al ${fechaCorta(estado.hasta)}`;
  if (estado.desde) return `Desde el ${fechaCorta(estado.desde)}`;
  if (estado.hasta) return `Hasta el ${fechaCorta(estado.hasta)}`;
  return 'Todo el historial';
}

const mesComoFecha = (mes: string) => new Date(Number(mes.slice(0, 4)), Number(mes.slice(5)) - 1, 1);
const sumarMes = (mes: string, n: number) => mesDe(new Date(mesComoFecha(mes).getFullYear(), mesComoFecha(mes).getMonth() + n, 15).toISOString());

export function iniciarMovimientos() {
  $('mes-anterior').onclick = () => { estado.mes = sumarMes(estado.mes, -1); estado.alcance = 'mes'; dibujarMovimientos(); };
  $('mes-siguiente').onclick = () => { estado.mes = sumarMes(estado.mes, 1); estado.alcance = 'mes'; dibujarMovimientos(); };
  $<HTMLInputElement>('buscar').oninput = (e) => { estado.texto = (e.target as HTMLInputElement).value; dibujarMovimientos(); };
  $('busqueda-limpiar').onclick = () => { limpiarBusqueda(); dibujarMovimientos(); };
  $('filtros-abrir').onclick = abrirFiltros;
  const hoja = $<HTMLDialogElement>('hoja-filtros');
  hoja.addEventListener('click', (e) => { if (e.target === hoja) hoja.close(); });
}

function pasaFiltro(m: Movimiento, yo: string) {
  if (estado.filtro === 'todos') return true;
  return tipoDe(m, yo) === estado.filtro;
}

export function dibujarMovimientos() {
  const yo = bd.leer(app.db, 'usuario');
  const todos = bd.listar(app.db).filter(cuenta);
  const actual = mesDe(new Date().toISOString());
  const nombres = new Map(bd.listarCategorias(app.db).map((c) => [c.id, c.nombre]));
  const masViejo = todos.length ? mesDe(todos[todos.length - 1].fecha) : actual;

  $('mes-rotulo').textContent = nombreMes(mesComoFecha(estado.mes));
  $<HTMLButtonElement>('mes-anterior').disabled = estado.mes <= masViejo;
  $<HTMLButtonElement>('mes-siguiente').disabled = estado.mes >= actual;

  const alcance = alcanceActual();
  const { desde: desdeActual } = periodoActual();
  const delAlcance = alcance === 'actual' ? (desdeActual ? todos.filter((m) => Date.parse(m.fecha) >= desdeActual.getTime()) : todos)
    : alcance === 'mes' ? todos.filter((m) => mesDe(m.fecha) === estado.mes)
    : alcance === 'fechas' ? todos.filter((m) => enRango(m, estado.desde, estado.hasta)) : todos;
  const delMes = delAlcance.filter((m) => coincideCategoria(m, estado.categoria) && coincideTexto(m, estado.texto));
  $('vista-movs').querySelector('.selector')!.toggleAttribute('hidden', alcance !== 'mes');
  const rotuloAlcance = $('alcance');
  rotuloAlcance.hidden = alcance === 'mes';
  rotuloAlcance.textContent = textoAlcance();
  const activos = (estado.filtro !== 'todos' ? 1 : 0) + (estado.categoria !== null ? 1 : 0) + (estado.desde || estado.hasta ? 1 : 0) + (estado.alcance === 'todo' || estado.alcance === 'mes' ? 1 : 0);
  $('filtros-abrir').textContent = activos ? `Filtros (${activos})` : 'Filtros';
  const resumen = [...totales(delMes, yo)];
  $('totales').replaceChildren(...(resumen.length ? resumen : [['ARS', { ingresos: 0, gastos: 0, ahorro: 0 }] as const]).map(([moneda, t]) => {
    const tarjeta = crear('div');
    tarjeta.className = 'grupo resumen3';
    for (const [rotulo, valor, clase] of [['Ingresos', t.ingresos, 'ingreso'], ['Gastos', t.gastos, 'gasto'], ['Ahorro', t.ahorro, '']] as const) {
      const col = crear('div');
      col.append(crear('small', rotulo), crear('strong', plataCorta(valor, moneda)));
      col.className = clase;
      tarjeta.append(col);
    }
    return tarjeta;
  }));

  const todosVisibles = delMes.filter((m) => pasaFiltro(m, yo));
  const visibles = todosVisibles.slice(0, LIMITE);
  const aviso = hayFiltros() || alcance !== 'actual';
  $('busqueda-aviso').hidden = !aviso;
  $('busqueda-cuenta').textContent = todosVisibles.length === 1 ? '1 movimiento'
    : todosVisibles.length > LIMITE ? `${todosVisibles.length} movimientos · se muestran los primeros ${LIMITE}` : `${todosVisibles.length} movimientos`;
  const grupos = agruparPorDia(visibles).flatMap((g) => {
    const titulo = crear('h2', etiquetaDia(g.dia));
    titulo.className = 'titulo-grupo';
    const lista = crear('ul');
    lista.className = 'grupo';
    lista.append(...g.movimientos.map((m) => filaMovimiento(m, yo, nombres, () => abrirDetalle(m.id))));
    return [titulo, lista];
  });
  $('lista').replaceChildren(...(grupos.length ? grupos : [crearVacio(aviso ? 'Ningún movimiento coincide con la búsqueda.' : 'No hay movimientos para mostrar.', aviso ? 'M21 21l-4.3-4.3M11 18a7 7 0 1 1 0-14 7 7 0 0 1 0 14z' : 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01')]));
}

function abrirFiltros() {
  const hoja = $<HTMLDialogElement>('hoja-filtros');
  const redibujar = () => { dibujarMovimientos(); pintar(); };

  const pintar = () => {
    const alcance = alcanceActual();
    const segmentos = crear('div');
    segmentos.className = 'segmentos';
    segmentos.setAttribute('role', 'group');
    segmentos.setAttribute('aria-label', 'Período');
    for (const [texto, valor] of [['Actual', 'actual'], ['Mes', 'mes'], ['Fechas', 'fechas'], ['Todo', 'todo']] as [string, Alcance][]) {
      const b = crear('button', texto);
      b.setAttribute('aria-pressed', String(alcance === valor));
      b.onclick = () => { estado.alcance = valor; if (valor !== 'fechas') { estado.desde = ''; estado.hasta = ''; } redibujar(); };
      segmentos.append(b);
    }
    const tipos = crear('div');
    tipos.className = 'segmentos';
    tipos.setAttribute('role', 'group');
    tipos.setAttribute('aria-label', 'Tipo');
    for (const [texto, valor] of [['Todos', 'todos'], ['Gastos', 'gasto'], ['Ingresos', 'ingreso'], ['Traspasos', 'traspaso']] as [string, Filtro][]) {
      const b = crear('button', texto);
      b.setAttribute('aria-pressed', String(estado.filtro === valor));
      b.onclick = () => { estado.filtro = valor; redibujar(); };
      tipos.append(b);
    }
    const partes: Node[] = [crear('h2', 'Filtros'), crear('h3', 'Período'), segmentos];

    if (alcance === 'fechas') {
      const rango = crear('div');
      rango.className = 'rango';
      for (const [rotulo, clave] of [['Desde', 'desde'], ['Hasta', 'hasta']] as const) {
        const l = crear('label', rotulo);
        l.className = 'etiqueta-campo';
        const i = document.createElement('input');
        i.type = 'date';
        i.value = estado[clave];
        i.onchange = () => { estado[clave] = i.value; estado.alcance = 'fechas'; dibujarMovimientos(); };
        l.append(i);
        rango.append(l);
      }
      partes.push(rango);
    }

    const fichas = crear('div');
    fichas.className = 'fichas envuelta';
    const ficha = (texto: string, valor: string | null) => {
      const b = crear('button', texto);
      b.className = 'ficha';
      b.setAttribute('aria-pressed', String(estado.categoria === valor));
      b.onclick = () => { estado.categoria = valor; redibujar(); };
      return b;
    };
    fichas.append(ficha('Todas', null), ficha('Sin categoría', SIN_CATEGORIA), ...bd.listarCategorias(app.db).map((c) => ficha(c.nombre, c.id)));
    partes.push(crear('h3', 'Tipo'), tipos, crear('h3', 'Categoría'), fichas);

    const listo = crear('button', 'Listo');
    listo.className = 'boton';
    listo.onclick = () => hoja.close();
    const limpiar = crear('button', 'Limpiar filtros y búsqueda');
    limpiar.className = 'enlace';
    limpiar.onclick = () => { limpiarBusqueda(); redibujar(); };
    partes.push(limpiar, listo);
    hoja.replaceChildren(...partes);
  };
  pintar();
  if (!hoja.open) hoja.showModal();
}
