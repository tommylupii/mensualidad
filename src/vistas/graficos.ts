import { app } from '../contexto';
import * as bd from '../db';
import { $, crear, fechaLarga, nombreMes, plata, svg } from '../dom';
import {
  barras, gastosDe, inicioPeriodo, monedasDeGastos, porCategoria, sumarPeriodo, totalEntre,
  type Barra, type Periodo,
} from '../logica';
import { dibujarPresupuesto } from './presupuesto';

export const grafico: { periodo: Periodo; inicio: Date; moneda: string } = {
  periodo: 'mes', inicio: inicioPeriodo('mes', new Date()), moneda: '',
};

function nombreCategoria(id: string | null, nombres: Map<string, string>) {
  return id === null ? 'Sin categoría' : nombres.get(id) ?? 'Sin categoría';
}

function dibujarBarras(barrasPeriodo: Barra[], moneda: string) {
  const W = 320, H = 150, arriba = 14, abajo = 18;
  const alto = H - arriba - abajo;
  const lienzo = $('grafico-tiempo');
  const detalle = $('detalle-barra');
  const maximo = Math.max(...barrasPeriodo.map((b) => b.total), 0);
  const ancho = W / barrasPeriodo.length;
  const hueco = Math.min(4, ancho * 0.25);
  const hijos: Element[] = [];
  const seleccionables: SVGElement[] = [];
  const texto = (b: Barra) => {
    const dia = lienzo.dataset.periodo === 'anio'
      ? fechaLarga(b.desde, { month: 'long', year: 'numeric' })
      : fechaLarga(b.desde, { weekday: 'long', day: 'numeric', month: 'long' });
    return `${dia}: ${plata(b.total, moneda)}`;
  };

  barrasPeriodo.forEach((b, i) => {
    const x = i * ancho + hueco / 2;
    const w = ancho - hueco;
    const h = maximo > 0 ? (b.total / maximo) * alto : 0;
    const y = arriba + alto - h;
    let rect: SVGElement | null = null;
    if (h > 0) {
      const r = Math.min(4, w / 2, h);
      rect = svg('path', {
        class: 'barra',
        d: `M${x} ${y + h}V${y + r}a${r} ${r} 0 0 1 ${r} ${-r}H${x + w - r}a${r} ${r} 0 0 1 ${r} ${r}V${y + h}Z`,
      });
      seleccionables.push(rect);
      hijos.push(rect);
    }
    const golpe = svg('rect', { x: i * ancho, y: 0, width: ancho, height: H - abajo, fill: 'transparent' });
    golpe.addEventListener('click', () => {
      seleccionables.forEach((s) => s.classList.remove('sel'));
      rect?.classList.add('sel');
      detalle.textContent = texto(b);
    });
    hijos.push(golpe);

    const cadaCuantos = barrasPeriodo.length > 12 ? 5 : 1;
    if (i % cadaCuantos === 0) {
      const etiqueta = barrasPeriodo.length === 12
        ? fechaLarga(b.desde, { month: 'short' })
        : barrasPeriodo.length === 7 ? fechaLarga(b.desde, { weekday: 'short' }) : String(b.desde.getDate());
      hijos.push(svg('text', { x: i * ancho + ancho / 2, y: H - 5, 'text-anchor': 'middle' }, etiqueta));
    }
  });
  if (maximo > 0) {
    for (const f of [0.5, 1]) hijos.unshift(svg('line', { class: 'guia', x1: 0, x2: W, y1: arriba + alto * (1 - f), y2: arriba + alto * (1 - f) }));
  }
  hijos.push(svg('line', { class: 'eje', x1: 0, x2: W, y1: arriba + alto, y2: arriba + alto }));
  hijos.push(svg('text', { x: 0, y: 9 }, maximo > 0 ? `Máximo: ${plata(maximo, moneda)}` : 'Sin gastos en este período'));
  lienzo.replaceChildren(...hijos);
  detalle.textContent = 'Tocá una barra para ver el detalle.';
}

export function dibujarGraficos() {
  const yo = bd.leer(app.db, 'usuario');
  const todos = bd.listar(app.db);
  const monedas = monedasDeGastos(todos, yo);
  const selectMoneda = $<HTMLSelectElement>('moneda');
  if (!monedas.includes(grafico.moneda)) grafico.moneda = monedas[0] ?? 'ARS';
  selectMoneda.replaceChildren(...(monedas.length ? monedas : ['ARS']).map((m) => new Option(m, m, false, m === grafico.moneda)));
  selectMoneda.hidden = monedas.length < 2;

  const { periodo, inicio, moneda } = grafico;
  const fin = sumarPeriodo(periodo, inicio, 1);
  const anterior = sumarPeriodo(periodo, inicio, -1);
  const gastos = gastosDe(todos, yo, moneda);
  const nombres = new Map(bd.listarCategorias(app.db).map((c) => [c.id, c.nombre]));

  $('grafico-tiempo').dataset.periodo = periodo;
  document.querySelectorAll<HTMLButtonElement>('#periodos button').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.periodo === periodo));
  });
  $('rotulo').textContent = periodo === 'anio' ? String(inicio.getFullYear())
    : periodo === 'mes' ? nombreMes(inicio)
    : `${fechaLarga(inicio, { day: 'numeric', month: 'short' })} – ${fechaLarga(new Date(fin.getTime() - 1), { day: 'numeric', month: 'short' })}`;
  $<HTMLButtonElement>('siguiente').disabled = fin.getTime() > Date.now();

  const total = totalEntre(gastos, inicio, fin);
  const previo = totalEntre(gastos, anterior, inicio);
  const comparacion = previo === 0 ? 'Sin gastos en el período anterior'
    : total === previo ? 'Igual que el período anterior'
    : `${Math.round(Math.abs(total - previo) / previo * 100)}% ${total > previo ? 'más' : 'menos'} que el período anterior (${plata(previo, moneda)})`;
  $('total-graf').textContent = plata(total, moneda);
  $('comparacion-graf').textContent = comparacion;

  const serie = barras(gastos, periodo, inicio);
  dibujarBarras(serie, moneda);
  $('grafico-tiempo').setAttribute('aria-label', `Gastos por ${periodo === 'anio' ? 'mes' : 'día'}, total ${plata(total, moneda)}`);

  if (periodo === 'mes') {
    const hay = dibujarPresupuesto('presupuesto-graf', 'presupuesto-graf-titulo', gastosDe(todos, yo, 'ARS'), nombres, inicio);
    $('presupuesto-graf-pista').hidden = hay;
  } else {
    $('presupuesto-graf-pista').hidden = true;
    $('presupuesto-graf').hidden = true;
    $('presupuesto-graf-titulo').hidden = true;
  }

  const cats = porCategoria(gastos, inicio, fin);
  $('categorias-graf').replaceChildren(...cats.map((c) => {
    const li = crear('li');
    li.className = 'fila-cat';
    const fila = crear('div');
    const parte = total > 0 ? (c.total / total) * 100 : 0;
    fila.append(crear('span', nombreCategoria(c.categoria, nombres)),
      crear('span', `${plata(c.total, moneda)} · ${Math.round(parte)}%`));
    const barra = svg('svg', { 'aria-hidden': 'true' });
    barra.append(
      svg('rect', { class: 'pista', width: '100%', height: 8, rx: 4 }),
      svg('rect', { class: 'relleno', width: `${Math.max(parte, 1)}%`, height: 8, rx: 4 }),
    );
    li.append(fila, barra);
    return li;
  }));
  if (!cats.length) $('categorias-graf').replaceChildren(Object.assign(crear('li', 'Sin gastos en este período.'), { className: 'vacio' }));

  const tabla = $('tabla');
  const filas = cats.map((c) => [nombreCategoria(c.categoria, nombres), plata(c.total, moneda)]);
  tabla.replaceChildren(
    ...[['Categoría', 'Gasto'], ...filas, ...serie.map((b) => [
      periodo === 'anio' ? fechaLarga(b.desde, { month: 'long' }) : fechaLarga(b.desde, { day: 'numeric', month: 'short' }),
      plata(b.total, moneda),
    ])].map(([a, b], i) => {
      const tr = crear('tr');
      const celda = i === 0 ? 'th' : 'td';
      tr.append(crear(celda, a), crear(celda, b));
      return tr;
    }),
  );
}


export function iniciarGraficos() {
  document.querySelectorAll<HTMLButtonElement>('#periodos button').forEach((b) => {
    b.onclick = () => {
      grafico.periodo = b.dataset.periodo as Periodo;
      grafico.inicio = inicioPeriodo(grafico.periodo, new Date());
      dibujarGraficos();
    };
  });
  $('anterior').onclick = () => { grafico.inicio = sumarPeriodo(grafico.periodo, grafico.inicio, -1); dibujarGraficos(); };
  $('siguiente').onclick = () => { grafico.inicio = sumarPeriodo(grafico.periodo, grafico.inicio, 1); dibujarGraficos(); };
  $('presupuesto-graf-pista').onclick = () => app.irA('ajustes');
  $('moneda').onchange = () => { grafico.moneda = $<HTMLSelectElement>('moneda').value; dibujarGraficos(); };
}
