import { app } from '../contexto';
import * as bd from '../db';
import { $, crear, fechaLarga, nombreMes, plata, svg } from '../dom';
import {
  barras, barrasDiarias, deslizamiento, escalaEje, etiquetaEje, gastosDe, inicioPeriodo, monedasDeGastos, porCategoria, sumarPeriodo, totalEntre,
  type Barra, type Periodo,
} from '../logica';
import { periodoActual } from './periodo';
import { dibujarPresupuesto } from './presupuesto';

export const grafico: { periodo: Periodo | 'actual'; inicio: Date; moneda: string } = {
  periodo: 'actual', inicio: inicioPeriodo('mes', new Date()), moneda: '',
};

function nombreCategoria(id: string | null, nombres: Map<string, string>) {
  return id === null ? 'Sin categoría' : nombres.get(id) ?? 'Sin categoría';
}

function dibujarBarras(barrasPeriodo: Barra[], moneda: string) {
  const W = 320, H = 150, arriba = 14, abajo = 18, izquierda = 38;
  const alto = H - arriba - abajo;
  const lienzo = $('grafico-tiempo');
  const detalle = $('detalle-barra');
  const maximo = Math.max(...barrasPeriodo.map((b) => b.total), 0);
  const { tope, marcas } = escalaEje(maximo);
  const ancho = (W - izquierda) / barrasPeriodo.length;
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
    const x = izquierda + i * ancho + hueco / 2;
    const w = ancho - hueco;
    const h = tope > 0 ? (b.total / tope) * alto : 0;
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
    const golpe = svg('rect', { x: izquierda + i * ancho, y: 0, width: ancho, height: H - abajo, fill: 'transparent' });
    golpe.addEventListener('click', () => {
      seleccionables.forEach((s) => s.classList.remove('sel'));
      rect?.classList.add('sel');
      detalle.textContent = texto(b);
    });
    hijos.push(golpe);

    const cadaCuantos = barrasPeriodo.length > 12 ? Math.ceil(barrasPeriodo.length / 7) : 1;
    if (i % cadaCuantos === 0) {
      const etiqueta = lienzo.dataset.periodo === 'anio'
        ? fechaLarga(b.desde, { month: 'short' })
        : barrasPeriodo.length === 7 ? fechaLarga(b.desde, { weekday: 'short' })
        : barrasPeriodo.length > 45 ? fechaLarga(b.desde, { day: 'numeric', month: 'short' }) : String(b.desde.getDate());
      hijos.push(svg('text', { x: izquierda + i * ancho + ancho / 2, y: H - 5, 'text-anchor': 'middle' }, etiqueta));
    }
  });
  for (const marca of marcas) {
    const y = arriba + alto * (1 - marca / tope);
    hijos.unshift(svg('line', { class: 'guia', x1: izquierda, x2: W, y1: y, y2: y }));
    hijos.push(svg('text', { class: 'valor-eje', x: izquierda - 6, y: y + 3, 'text-anchor': 'end' }, etiquetaEje(marca)));
  }
  hijos.push(svg('line', { class: 'eje', x1: izquierda, x2: W, y1: arriba + alto, y2: arriba + alto }));
  if (maximo === 0) hijos.push(svg('text', { x: izquierda, y: 9 }, 'Sin gastos en este período'));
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

  const { periodo: modo, moneda } = grafico;
  const esActual = modo === 'actual';
  const periodo: Periodo = esActual ? 'mes' : modo;
  const ahora = new Date();
  const gastos = gastosDe(todos, yo, moneda);
  const nombres = new Map(bd.listarCategorias(app.db).map((c) => [c.id, c.nombre]));
  const actual = periodoActual(ahora);
  const primero = gastos.reduce((m, g) => Math.min(m, g.t), ahora.getTime());
  const inicio = esActual ? (actual.desde ?? new Date(primero)) : grafico.inicio;
  const fin = esActual ? new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate() + 1) : sumarPeriodo(periodo, inicio, 1);
  const anterior = sumarPeriodo(periodo, inicio, -1);

  $('grafico-tiempo').dataset.periodo = modo;
  document.querySelectorAll<HTMLButtonElement>('#periodos button').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.periodo === modo));
  });
  $('rotulo').textContent = esActual ? actual.texto
    : periodo === 'anio' ? String(inicio.getFullYear())
    : periodo === 'mes' ? nombreMes(inicio)
    : `${fechaLarga(inicio, { day: 'numeric', month: 'short' })} – ${fechaLarga(new Date(fin.getTime() - 1), { day: 'numeric', month: 'short' })}`;
  $<HTMLButtonElement>('anterior').hidden = esActual;
  $<HTMLButtonElement>('siguiente').hidden = esActual;
  $<HTMLButtonElement>('siguiente').disabled = fin.getTime() > Date.now();

  const total = totalEntre(gastos, inicio, fin);
  const previo = totalEntre(gastos, anterior, inicio);
  const comparacion = esActual ? ''
    : previo === 0 ? 'Sin gastos en el período anterior'
    : total === previo ? 'Igual que el período anterior'
    : `${Math.round(Math.abs(total - previo) / previo * 100)}% ${total > previo ? 'más' : 'menos'} que el período anterior (${plata(previo, moneda)})`;
  $('total-graf').textContent = plata(total, moneda);
  $('comparacion-graf').textContent = comparacion;
  $('comparacion-graf').hidden = esActual;

  const serie = esActual ? barrasDiarias(gastos, inicio, fin) : barras(gastos, periodo, inicio);
  dibujarBarras(serie, moneda);
  $('grafico-tiempo').setAttribute('aria-label', `Gastos por ${periodo === 'anio' ? 'mes' : 'día'}, total ${plata(total, moneda)}`);

  if (periodo === 'mes') {
    const mesDelPresupuesto = esActual ? inicioPeriodo('mes', ahora) : inicio;
    const hay = dibujarPresupuesto('presupuesto-graf', 'presupuesto-graf-titulo', gastosDe(todos, yo, 'ARS'), nombres, mesDelPresupuesto);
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

}

export function iniciarGraficos() {
  document.querySelectorAll<HTMLButtonElement>('#periodos button').forEach((b) => {
    b.onclick = () => {
      grafico.periodo = b.dataset.periodo as Periodo | 'actual';
      grafico.inicio = inicioPeriodo(grafico.periodo === 'actual' ? 'mes' : grafico.periodo, new Date());
      dibujarGraficos();
    };
  });
  $('anterior').onclick = () => { if (grafico.periodo !== 'actual') { grafico.inicio = sumarPeriodo(grafico.periodo, grafico.inicio, -1); dibujarGraficos(); } };
  $('siguiente').onclick = () => { if (grafico.periodo !== 'actual') { grafico.inicio = sumarPeriodo(grafico.periodo, grafico.inicio, 1); dibujarGraficos(); } };
  $('presupuesto-graf-pista').onclick = () => app.irA('ajustes');
  const lienzo = $('grafico-tiempo');
  let toque: { x: number; y: number; t: number } | null = null;
  lienzo.addEventListener('touchstart', (e) => {
    toque = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY, t: e.timeStamp } : null;
  }, { passive: true });
  lienzo.addEventListener('touchend', (e) => {
    if (!toque) return;
    const fin = e.changedTouches[0];
    const sentido = deslizamiento(fin.clientX - toque.x, fin.clientY - toque.y, e.timeStamp - toque.t);
    toque = null;
    if (sentido !== 0 && grafico.periodo !== 'actual') $(sentido < 0 ? 'anterior' : 'siguiente').click();
  });
  $('moneda').onchange = () => { grafico.moneda = $<HTMLSelectElement>('moneda').value; dibujarGraficos(); };
}
