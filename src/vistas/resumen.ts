import { app } from '../contexto';
import * as bd from '../db';
import { $, fechaYHora, nombreMes, plata, plataCorta } from '../dom';
import {
  cuenta, desdeConteo, esGastoPendiente, reinicioMensual, tamanoMonto, gastoMesYMesPrevio, gastosDe, mesDe, monedasDeGastos,
  totales,
} from '../logica';
import { candidatosAhora } from './detalle-aporte';
import { abrirRevision } from './revision';
import { abrirConteo } from './conteo';

export function iniciarResumen(alCategorizar: () => void) {
  $('resumen-categorizar').onclick = alCategorizar;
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
}
