import { app } from '../contexto';
import * as bd from '../db';
import { $, crear, fechaYHora, nombreMes, plata, plataCorta, svg } from '../dom';
import {
  cuenta, desdeConteo, esGastoPendiente, reinicioMensual, tamanoMonto, gastoMesYMesPrevio, gastosDe, inicioPeriodo, mesDe, monedasDeGastos, porCategoria,
  sumarPeriodo, totales,
} from '../logica';
import { abrirDetalle } from './detalle';
import { candidatosAhora } from './detalle-aporte';
import { abrirRevision } from './revision';
import { abrirConteo } from './conteo';
import { filaMovimiento } from './fila';
import { dibujarPresupuesto } from './presupuesto';

export function iniciarResumen(alCategorizar: () => void, alVerTodos: () => void) {
  $('resumen-categorizar').onclick = alCategorizar;
  $('resumen-ver-todos').onclick = alVerTodos;
  $('resumen-presupuesto-pista').onclick = () => app.irA('ajustes');
  $('resumen-revisar').onclick = abrirRevision;
  $('resumen-reiniciar').onclick = abrirConteo;
}

export function dibujarResumen() {
  const yo = bd.leer(app.db, 'usuario');
  const todos = bd.listar(app.db).filter(cuenta);
  const nombres = new Map(bd.listarCategorias(app.db).map((c) => [c.id, c.nombre]));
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

  const inicio = inicioPeriodo('mes', ahora);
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

  const hayPresupuesto = dibujarPresupuesto('resumen-presupuesto', 'resumen-presupuesto-titulo', gastosDe(contados, yo, 'ARS'), nombres, inicio);
  $('resumen-presupuesto-pista').hidden = hayPresupuesto;

  const posibles = candidatosAhora().length;
  $('resumen-aportes').hidden = posibles === 0;
  $('resumen-aportes-texto').textContent = posibles === 1 ? '1 traspaso para revisar' : `${posibles} traspasos para revisar`;
  $('resumen-avisos').hidden = pendientes === 0 && posibles === 0;

  const cats = (mensual ? porCategoria(gastos, inicio, sumarPeriodo('mes', inicio, 1))
    : porCategoria(gastos, new Date(0), new Date(ahora.getTime() + 1))).slice(0, 5);
  const totalMes = mensual ? hastaHoy : gastos.reduce((a, g) => a + g.centavos, 0) / 100;
  $('resumen-categorias').replaceChildren(...(cats.length ? cats : []).map((c) => {
    const li = crear('li');
    li.className = 'fila-cat';
    const fila = crear('div');
    const parte = totalMes > 0 ? (c.total / totalMes) * 100 : 0;
    fila.append(crear('span', c.categoria === null ? 'Sin categoría' : nombres.get(c.categoria) ?? 'Sin categoría'),
      crear('span', `${plata(c.total, principal)} · ${Math.round(parte)}%`));
    const barra = svg('svg', { 'aria-hidden': 'true' });
    barra.append(
      svg('rect', { class: 'pista', width: '100%', height: 8, rx: 4 }),
      svg('rect', { class: 'relleno', width: `${Math.max(parte, 1)}%`, height: 8, rx: 4 }),
    );
    li.append(fila, barra);
    return li;
  }));
  $('resumen-sin-gastos').hidden = cats.length > 0;
  $('resumen-categorias').hidden = cats.length === 0;

  $('resumen-ultimos').replaceChildren(...todos.slice(0, 6).map((m) =>
    filaMovimiento(m, yo, nombres, () => abrirDetalle(m.id), true)));
  $('resumen-ultimos').hidden = todos.length === 0;
}
