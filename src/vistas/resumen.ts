import { app } from '../contexto';
import * as bd from '../db';
import { $, fechaYHora, nombreMes, plata, plataAuto, plataCorta, svg } from '../dom';
import * as dm from '../dbmetas';
import { totalMetas } from '../metas';
import {
  cuenta, desdeConteo, esGastoPendiente, reinicioMensual, tamanoMonto, gastoMesYMesPrevio, gastosDe, mesDe, monedasDeGastos,
  totales,
} from '../logica';
import { abrirDetalle } from './detalle';
import { candidatosAhora } from './detalle-aporte';
import { filaMovimiento } from './fila';
import { abrirRevision } from './revision';
import { abrirConteo } from './conteo';

export function iniciarResumen(alCategorizar: () => void, alVerTodos: () => void, alVerMetas: () => void) {
  $('resumen-categorizar').onclick = alCategorizar;
  $('resumen-ver-todos').onclick = alVerTodos;
  $('resumen-metas-ver').onclick = alVerMetas;
  $('resumen-revisar').onclick = abrirRevision;
  $('resumen-reiniciar').onclick = abrirConteo;
}

export function dibujarResumen() {
  const yo = bd.leer(app.db, 'usuario');
  const todos = bd.listar(app.db).filter(cuenta);
  const ahora = new Date();
  const mes = mesDe(ahora.toISOString());
  const mensual = reinicioMensual(bd.leer(app.db, 'reinicio_mensual'));
  const pivote = desdeConteo(bd.leer(app.db, 'conteo_desde'), ahora, mensual);
  const contados = pivote ? todos.filter((m) => Date.parse(m.fecha) >= pivote.getTime()) : todos;
  const delMes = mensual ? contados.filter((m) => mesDe(m.fecha) === mes) : contados;

  $('resumen-mes').textContent = mensual ? nombreMes(ahora) : pivote ? `Desde el ${fechaYHora(pivote, { day: 'numeric', month: 'short' })}` : 'Todo el historial';
  $('resumen-ahorro-rotulo').textContent = mensual ? 'Ahorro del mes' : 'Ahorro acumulado';

  const porMoneda = [...totales(delMes, yo)];
  const monedas = monedasDeGastos(todos, yo);
  const principal = monedas[0] ?? porMoneda[0]?.[0] ?? 'ARS';
  const t = porMoneda.find(([m]) => m === principal)?.[1] ?? { ingresos: 0, gastos: 0, ahorro: 0 };
  const ahorro = plata(t.ahorro, principal);
  $('resumen-ahorro').textContent = ahorro;
  $('resumen-ahorro').dataset.tamano = tamanoMonto(ahorro);
  $('resumen-ingresos').textContent = plataCorta(t.ingresos, principal);
  $('resumen-gastos').textContent = plataCorta(t.gastos, principal);

  const gastos = gastosDe(contados, yo, principal);
  const { actual: hastaHoy, previo } = gastoMesYMesPrevio(gastos, ahora);
  $('resumen-reiniciar').textContent = pivote ? 'Cambiar el inicio del conteo…' : 'Empezar de cero…';
  $('resumen-comparacion').textContent = !mensual ? (pivote ? `Contando desde el ${fechaYHora(pivote, { day: 'numeric', month: 'short' })}` : 'Contando todo el historial')
    : pivote ? `Contando desde el ${fechaYHora(pivote, { day: 'numeric', month: 'short' })}`
    : previo === 0 ? 'Sin gastos el mes anterior para comparar'
    : hastaHoy === previo ? 'Gastos iguales a esta altura del mes anterior'
    : `Gastos: ${Math.round(Math.abs(hastaHoy - previo) / previo * 100)}% ${hastaHoy > previo ? 'más' : 'menos'} que a esta altura del mes anterior`;

  const pendientes = todos.filter((m) => esGastoPendiente(m, yo)).length;
  const aviso = $('resumen-pendientes');
  aviso.hidden = pendientes === 0;
  $('resumen-pendientes-texto').textContent = pendientes === 1
    ? '1 gasto sin categoría' : `${pendientes} gastos sin categoría`;

  const posibles = candidatosAhora().length;
  $('resumen-aportes').hidden = posibles === 0;
  $('resumen-aportes-texto').textContent = posibles === 1 ? '1 traspaso para revisar' : `${posibles} traspasos para revisar`;
  const avisos = $('resumen-avisos');
  avisos.hidden = ![...avisos.children].some((c) => !(c as HTMLElement).hidden);

  const metas = dm.listarMetas(app.db);
  const resumenMetas = $('resumen-metas');
  resumenMetas.hidden = metas.length === 0;
  if (metas.length) {
    const t = totalMetas(metas, dm.listarAportes(app.db), ahora);
    const pesos = (centavos: number) => plataAuto(centavos / 100, 'ARS');
    $('resumen-metas-montos').textContent = `${pesos(t.aportado)} de ${pesos(t.objetivo)}`;
    const barra = $('resumen-metas-barra');
    barra.replaceChildren(
      svg('rect', { class: 'pista', width: '100%', height: 8, rx: 4 }),
      svg('rect', { class: 'relleno', width: `${Math.min(Math.max(t.porcentaje, 1), 100)}%`, height: 8, rx: 4 }),
    );
    $('resumen-metas-nota').textContent = `${Math.floor(t.porcentaje)}% de ${metas.length === 1 ? '1 meta' : `${metas.length} metas`}`;
  }

  const nombres = new Map(bd.listarCategorias(app.db).map((c) => [c.id, c.nombre]));
  $('resumen-ultimos').replaceChildren(...todos.slice(0, 6).map((m) =>
    filaMovimiento(m, yo, nombres, () => abrirDetalle(m.id), true)));
  $('resumen-ultimos').hidden = todos.length === 0;
}
