import { app } from '../contexto';
import * as bd from '../db';
import { $, crear, nombreMes, plata, plataCorta, svg } from '../dom';
import {
  avancePresupuesto, cuenta, esGastoPendiente, gastoMesYMesPrevio, gastosDe, inicioPeriodo, mesDe, monedasDeGastos, porCategoria,
  sumarPeriodo, totales, type Gasto,
} from '../logica';
import { abrirDetalle } from './detalle';
import { filaMovimiento } from './fila';

export function iniciarResumen(alCategorizar: () => void, alVerTodos: () => void) {
  $('resumen-categorizar').onclick = alCategorizar;
  $('resumen-ver-todos').onclick = alVerTodos;
}

export function dibujarResumen() {
  const yo = bd.leer(app.db, 'usuario');
  const todos = bd.listar(app.db).filter(cuenta);
  const nombres = new Map(bd.listarCategorias(app.db).map((c) => [c.id, c.nombre]));
  const ahora = new Date();
  const mes = mesDe(ahora.toISOString());
  const delMes = todos.filter((m) => mesDe(m.fecha) === mes);

  $('resumen-mes').textContent = nombreMes(ahora);

  const porMoneda = [...totales(delMes, yo)];
  const monedas = monedasDeGastos(todos, yo);
  const principal = monedas[0] ?? porMoneda[0]?.[0] ?? 'ARS';
  const t = porMoneda.find(([m]) => m === principal)?.[1] ?? { ingresos: 0, gastos: 0, ahorro: 0 };
  $('resumen-ahorro').textContent = plata(t.ahorro, principal);
  $('resumen-ingresos').textContent = plataCorta(t.ingresos, principal);
  $('resumen-gastos').textContent = plataCorta(t.gastos, principal);

  const inicio = inicioPeriodo('mes', ahora);
  const gastos = gastosDe(todos, yo, principal);
  const { actual: hastaHoy, previo } = gastoMesYMesPrevio(gastos, ahora);
  $('resumen-comparacion').textContent = previo === 0 ? 'Sin gastos el mes anterior para comparar'
    : hastaHoy === previo ? 'Gastos iguales a esta altura del mes anterior'
    : `Gastos: ${Math.round(Math.abs(hastaHoy - previo) / previo * 100)}% ${hastaHoy > previo ? 'más' : 'menos'} que a esta altura del mes anterior`;

  const pendientes = todos.filter((m) => esGastoPendiente(m, yo)).length;
  const aviso = $('resumen-pendientes');
  aviso.hidden = pendientes === 0;
  $('resumen-pendientes-texto').textContent = pendientes === 1
    ? 'Tenés 1 gasto sin categoría' : `Tenés ${pendientes} gastos sin categoría`;

  dibujarPresupuesto(gastosDe(todos, yo, 'ARS'), nombres, inicio);

  const cats = porCategoria(gastos, inicio, sumarPeriodo('mes', inicio, 1)).slice(0, 5);
  const totalMes = hastaHoy;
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
    filaMovimiento(m, yo, nombres, () => abrirDetalle(m.id))));
  $('resumen-ultimos').hidden = todos.length === 0;
}

const TEXTO_ESTADO = { ok: 'Quedan', cerca: 'Casi en el tope: quedan', pasado: 'Te pasaste' } as const;

function dibujarPresupuesto(gastosArs: Gasto[], nombres: Map<string, string>, inicio: Date) {
  const topes = bd.listarTopes(app.db);
  const { filas, sinCategoria } = avancePresupuesto(gastosArs, topes, inicio, sumarPeriodo('mes', inicio, 1));
  const lista = $('resumen-presupuesto');
  const hay = filas.length > 0;
  lista.hidden = !hay;
  $('resumen-presupuesto-titulo').hidden = !hay;
  const items = filas.map((f) => {
    const li = crear('li');
    li.className = `fila-cat tope-${f.estado}`;
    const fila = crear('div');
    fila.append(crear('span', nombres.get(f.categoria) ?? 'Categoría'),
      crear('span', `${plataCorta(f.gastado, 'ARS')} de ${plataCorta(f.tope, 'ARS')}`));
    const barra = svg('svg', { 'aria-hidden': 'true' });
    barra.append(
      svg('rect', { class: 'pista', width: '100%', height: 8, rx: 4 }),
      svg('rect', { class: 'relleno', width: `${Math.min(Math.max(f.porcentaje, 1), 100)}%`, height: 8, rx: 4 }),
    );
    const estado = crear('small', `${TEXTO_ESTADO[f.estado]} ${plataCorta(Math.abs(f.restante), 'ARS')}`);
    estado.className = 'estado-tope';
    li.append(fila, barra, estado);
    return li;
  });
  if (hay && sinCategoria > 0) {
    const li = crear('li');
    li.className = 'fila-cat';
    const fila = crear('div');
    fila.append(crear('span', 'Sin categoría'), crear('span', plataCorta(sinCategoria, 'ARS')));
    const nota = crear('small', 'Categorizalos para que cuenten en su tope');
    nota.className = 'suave';
    li.append(fila, nota);
    items.push(li);
  }
  lista.replaceChildren(...items);
}
