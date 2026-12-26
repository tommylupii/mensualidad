import { app } from '../contexto';
import * as bd from '../db';
import { $, crear, etiquetaDia, nombreMes, plata } from '../dom';
import { agruparPorDia, cuenta, esGastoPendiente, mesDe, tipoDe, totales, type Movimiento } from '../logica';
import { abrirDetalle } from './detalle';
import { filaMovimiento } from './fila';

type Filtro = 'todos' | 'gasto' | 'ingreso' | 'traspaso' | 'pendientes';

const estado: { mes: string; filtro: Filtro } = { mes: mesDe(new Date().toISOString()), filtro: 'todos' };

const mesComoFecha = (mes: string) => new Date(Number(mes.slice(0, 4)), Number(mes.slice(5)) - 1, 1);
const sumarMes = (mes: string, n: number) => mesDe(new Date(mesComoFecha(mes).getFullYear(), mesComoFecha(mes).getMonth() + n, 15).toISOString());

export function iniciarMovimientos() {
  $('mes-anterior').onclick = () => { estado.mes = sumarMes(estado.mes, -1); dibujarMovimientos(); };
  $('mes-siguiente').onclick = () => { estado.mes = sumarMes(estado.mes, 1); dibujarMovimientos(); };
}

export function mostrarPendientes() {
  estado.filtro = 'pendientes';
  estado.mes = mesDe(new Date().toISOString());
}

function pasaFiltro(m: Movimiento, yo: string) {
  if (estado.filtro === 'todos') return true;
  if (estado.filtro === 'pendientes') return esGastoPendiente(m, yo);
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

  const delMes = todos.filter((m) => mesDe(m.fecha) === estado.mes);
  const resumen = [...totales(delMes, yo)];
  $('totales').replaceChildren(...(resumen.length ? resumen : [['ARS', { ingresos: 0, gastos: 0, ahorro: 0 }] as const]).map(([moneda, t]) => {
    const tarjeta = crear('div');
    tarjeta.className = 'grupo resumen3';
    for (const [rotulo, valor, clase] of [['Ingresos', t.ingresos, 'ingreso'], ['Gastos', t.gastos, ''], ['Ahorro', t.ahorro, '']] as const) {
      const col = crear('div');
      col.append(crear('small', rotulo), crear('strong', plata(valor, moneda)));
      col.className = clase;
      tarjeta.append(col);
    }
    return tarjeta;
  }));

  const pendientes = delMes.filter((m) => esGastoPendiente(m, yo)).length;
  const opciones: [Filtro, string][] = [['todos', 'Todos'], ['gasto', 'Gastos'], ['ingreso', 'Ingresos'], ['traspaso', 'Traspasos'],
    ['pendientes', pendientes ? `Sin categoría (${pendientes})` : 'Sin categoría']];
  $('filtros').replaceChildren(...opciones.map(([valor, texto]) => {
    const b = crear('button', texto);
    b.className = 'ficha';
    b.setAttribute('aria-pressed', String(estado.filtro === valor));
    b.onclick = () => { estado.filtro = valor; dibujarMovimientos(); };
    return b;
  }));

  const visibles = delMes.filter((m) => pasaFiltro(m, yo));
  const grupos = agruparPorDia(visibles).flatMap((g) => {
    const titulo = crear('h2', etiquetaDia(g.dia));
    titulo.className = 'titulo-grupo';
    const lista = crear('ul');
    lista.className = 'grupo';
    lista.append(...g.movimientos.map((m) => filaMovimiento(m, yo, nombres, () => abrirDetalle(m.id))));
    return [titulo, lista];
  });
  $('lista').replaceChildren(...(grupos.length ? grupos : [Object.assign(crear('p', 'No hay movimientos para mostrar.'), { className: 'vacio' })]));
}
