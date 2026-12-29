import { app } from '../contexto';
import { listarPeriodos } from '../dbperiodos';
import * as bd from '../db';
import { $, crear, fechaLarga, nombreMes, plata, svg } from '../dom';
import {
  SIN_CATEGORIA, barras, barrasDiarias, comerciosFrecuentes, cuenta, deslizamiento, escalaEje, etiquetaEje, gastosDe, ingresosDe,
  inicioPeriodo, mayoresMovimientos, monedasDeGastos, netoPorMes, porCategoria, reinicioMensual, ritmo, sumarPeriodo, totalEntre,
  type Barra, type NetoMes, type Periodo, type TramoPeriodo,
} from '../logica';
import { abrirDetalle } from './detalle';
import { filaMovimiento } from './fila';
import { periodoActual } from './periodo';
import { dibujarPresupuesto } from './presupuesto';

export type VistaGrafico = 'gastos' | 'ingresos' | 'ambos';

export const grafico: {
  periodo: Periodo | 'actual'; inicio: Date; moneda: string; atras: number; vista: VistaGrafico; categoria: string | null;
} = { periodo: 'actual', inicio: inicioPeriodo('mes', new Date()), moneda: '', atras: 0, vista: 'gastos', categoria: null };

function nombreCategoria(id: string | null, nombres: Map<string, string>) {
  return id === null ? 'Sin categoría' : nombres.get(id) ?? 'Sin categoría';
}

interface Serie { clase: string; barras: Barra[] }

const ROTULO_SERIE: Record<string, string> = { gasto: 'Gastos', ingreso: 'Ingresos' };

function trazoBarra(x: number, y: number, w: number, h: number) {
  const r = Math.min(4, w / 2, h);
  return `M${x} ${y + h}V${y + r}a${r} ${r} 0 0 1 ${r} ${-r}H${x + w - r}a${r} ${r} 0 0 1 ${r} ${r}V${y + h}Z`;
}

function dibujarBarras(series: Serie[], moneda: string, vacio: string) {
  const W = 320, H = 150, arriba = 14, abajo = 18, izquierda = 38;
  const alto = H - arriba - abajo;
  const lienzo = $('grafico-tiempo');
  const detalle = $('detalle-barra');
  const grupos = series[0].barras;
  const maximo = Math.max(...series.flatMap((s) => s.barras.map((b) => b.total)), 0);
  const { tope, marcas } = escalaEje(maximo);
  const ancho = (W - izquierda) / grupos.length;
  const hueco = Math.min(4, ancho * 0.25);
  const hijos: Element[] = [];
  const seleccionables: SVGElement[] = [];
  const texto = (i: number) => {
    const b = grupos[i];
    const dia = lienzo.dataset.periodo === 'anio'
      ? fechaLarga(b.desde, { month: 'long', year: 'numeric' })
      : fechaLarga(b.desde, { weekday: 'long', day: 'numeric', month: 'long' });
    const valores = series.length === 1
      ? plata(series[0].barras[i].total, moneda)
      : series.map((s) => `${ROTULO_SERIE[s.clase]} ${plata(s.barras[i].total, moneda)}`).join(' · ');
    return `${dia}: ${valores}`;
  };

  grupos.forEach((b, i) => {
    const wGrupo = ancho - hueco;
    const w = wGrupo / series.length - (series.length > 1 ? 0.5 : 0);
    const propias: SVGElement[] = [];
    series.forEach((serie, k) => {
      const x = izquierda + i * ancho + hueco / 2 + k * (w + 1);
      const h = tope > 0 ? (serie.barras[i].total / tope) * alto : 0;
      if (h <= 0) return;
      const rect = svg('path', { class: serie.clase === 'ingreso' ? 'barra ingreso' : 'barra', d: trazoBarra(x, arriba + alto - h, w, h) });
      propias.push(rect);
      seleccionables.push(rect);
      hijos.push(rect);
    });
    const golpe = svg('rect', { x: izquierda + i * ancho, y: 0, width: ancho, height: H - abajo, fill: 'transparent' });
    golpe.addEventListener('click', () => {
      seleccionables.forEach((e) => e.classList.remove('sel'));
      propias.forEach((e) => e.classList.add('sel'));
      detalle.textContent = texto(i);
    });
    hijos.push(golpe);

    const cadaCuantos = grupos.length > 12 ? Math.ceil(grupos.length / 7) : 1;
    if (i % cadaCuantos === 0) {
      const etiqueta = lienzo.dataset.periodo === 'anio'
        ? fechaLarga(b.desde, { month: 'short' })
        : grupos.length === 7 ? fechaLarga(b.desde, { weekday: 'short' })
        : grupos.length > 45 ? fechaLarga(b.desde, { day: 'numeric', month: 'short' }) : String(b.desde.getDate());
      hijos.push(svg('text', { x: izquierda + i * ancho + ancho / 2, y: H - 5, 'text-anchor': 'middle' }, etiqueta));
    }
  });
  for (const marca of marcas) {
    const y = arriba + alto * (1 - marca / tope);
    hijos.unshift(svg('line', { class: 'guia', x1: izquierda, x2: W, y1: y, y2: y }));
    hijos.push(svg('text', { class: 'valor-eje', x: izquierda - 6, y: y + 3, 'text-anchor': 'end' }, etiquetaEje(marca)));
  }
  hijos.push(svg('line', { class: 'eje', x1: izquierda, x2: W, y1: arriba + alto, y2: arriba + alto }));
  if (maximo === 0) hijos.push(svg('text', { x: izquierda, y: 9 }, vacio));
  lienzo.replaceChildren(...hijos);
  detalle.textContent = 'Tocá una barra para ver el detalle.';
}

function dibujarNeto(meses: NetoMes[], moneda: string) {
  const W = 320, H = 140, arriba = 10, abajo = 18, izquierda = 38;
  const alto = H - arriba - abajo;
  const lienzo = $('grafico-neto');
  const detalle = $('detalle-neto');
  const positivo = escalaEje(Math.max(...meses.map((m) => m.total), 0));
  const negativo = escalaEje(Math.max(...meses.map((m) => -m.total), 0));
  const rango = positivo.tope + negativo.tope;
  const hijos: Element[] = [];
  if (rango === 0) {
    hijos.push(svg('text', { x: izquierda, y: 14 }, 'Sin movimientos en estos meses'));
    lienzo.replaceChildren(...hijos);
    detalle.textContent = '';
    return;
  }
  const yCero = arriba + alto * (positivo.tope / rango);
  const unidad = alto / rango;
  const ancho = (W - izquierda) / meses.length;
  const hueco = Math.min(10, ancho * 0.3);
  const seleccionables: SVGElement[] = [];
  for (const marca of positivo.marcas) {
    const y = yCero - marca * unidad;
    hijos.push(svg('line', { class: 'guia', x1: izquierda, x2: W, y1: y, y2: y }),
      svg('text', { x: izquierda - 6, y: y + 3, 'text-anchor': 'end' }, etiquetaEje(marca)));
  }
  for (const marca of negativo.marcas) {
    const y = yCero + marca * unidad;
    hijos.push(svg('line', { class: 'guia', x1: izquierda, x2: W, y1: y, y2: y }),
      svg('text', { x: izquierda - 6, y: y + 3, 'text-anchor': 'end' }, `-${etiquetaEje(marca)}`));
  }
  meses.forEach((m, i) => {
    const x = izquierda + i * ancho + hueco / 2;
    const w = ancho - hueco;
    const h = Math.abs(m.total) * unidad;
    let rect: SVGElement | null = null;
    if (h > 0) {
      rect = svg('rect', {
        class: m.total >= 0 ? 'positiva' : 'negativa', x, y: m.total >= 0 ? yCero - h : yCero, width: w, height: Math.max(h, 1), rx: 2,
      });
      seleccionables.push(rect);
      hijos.push(rect);
    }
    const golpe = svg('rect', { x: izquierda + i * ancho, y: 0, width: ancho, height: H - abajo, fill: 'transparent' });
    golpe.addEventListener('click', () => {
      seleccionables.forEach((e) => e.classList.remove('sel'));
      rect?.classList.add('sel');
      detalle.textContent = `${nombreMes(m.desde)}: ${m.total < 0 ? 'te pasaste ' : m.total === 0 ? 'quedaste en ' : 'te sobró '}${plata(Math.abs(m.total), moneda)}`;
    });
    hijos.push(golpe, svg('text', { x: izquierda + i * ancho + ancho / 2, y: H - 5, 'text-anchor': 'middle' }, fechaLarga(m.desde, { month: 'short' })));
  });
  hijos.push(svg('line', { class: 'eje', x1: izquierda, x2: W, y1: yCero, y2: yCero }));
  lienzo.replaceChildren(...hijos);
  detalle.textContent = 'Tocá una barra para ver el detalle.';
}

function rotuloCerrado(t: TramoPeriodo): string {
  const largo = (d: Date) => fechaLarga(d, { day: 'numeric', month: 'short', year: 'numeric' });
  if (!t.desde) return `Hasta el ${largo(new Date(t.hasta.getTime() - 1))}`;
  const mesEntero = t.desde.getDate() === 1 && t.desde.getHours() === 0 && t.desde.getMinutes() === 0
    && t.hasta.getTime() === new Date(t.desde.getFullYear(), t.desde.getMonth() + 1, 1).getTime();
  return mesEntero ? nombreMes(t.desde) : `${largo(t.desde)} – ${largo(new Date(t.hasta.getTime() - 1))}`;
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
  const nombres = new Map(bd.listarCategorias(app.db).map((c) => [c.id, c.nombre]));
  const gastosTodos = gastosDe(todos, yo, moneda);
  const ingresos = ingresosDe(todos, yo, moneda);
  const { vista, categoria } = grafico;
  const gastos = categoria === null ? gastosTodos
    : gastosTodos.filter((g) => (categoria === SIN_CATEGORIA ? g.categoria === null || !nombres.has(g.categoria) : g.categoria === categoria));
  const actual = periodoActual(ahora);
  const primero = [...gastosTodos, ...ingresos].reduce((m, g) => Math.min(m, g.t), ahora.getTime());
  const contados = todos.filter(cuenta).map((m) => Date.parse(m.fecha));
  const cerrados = esActual
    ? listarPeriodos(app.db).filter((t) => actual.desde !== null && t.hasta.getTime() <= actual.desde.getTime()
      && contados.some((f) => f >= (t.desde?.getTime() ?? -Infinity) && f < t.hasta.getTime()))
    : [];
  grafico.atras = Math.min(grafico.atras, cerrados.length);
  const cerrado = esActual && grafico.atras > 0 ? cerrados[grafico.atras - 1] : null;
  const inicio = cerrado ? (cerrado.desde ?? new Date(primero)) : esActual ? (actual.desde ?? new Date(primero)) : grafico.inicio;
  const fin = cerrado ? cerrado.hasta : esActual ? new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate() + 1) : sumarPeriodo(periodo, inicio, 1);
  const anterior = sumarPeriodo(periodo, inicio, -1);

  $('grafico-tiempo').dataset.periodo = modo;
  document.querySelectorAll<HTMLButtonElement>('#periodos button').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.periodo === modo));
  });
  $('rotulo').textContent = cerrado ? rotuloCerrado(cerrado) : esActual ? actual.texto
    : periodo === 'anio' ? String(inicio.getFullYear())
    : periodo === 'mes' ? nombreMes(inicio)
    : `${fechaLarga(inicio, { day: 'numeric', month: 'short' })} – ${fechaLarga(new Date(fin.getTime() - 1), { day: 'numeric', month: 'short' })}`;
  $<HTMLButtonElement>('anterior').disabled = esActual && grafico.atras >= cerrados.length;
  $<HTMLButtonElement>('siguiente').disabled = esActual ? grafico.atras === 0 : fin.getTime() > Date.now();

  const hayGastos = vista !== 'ingresos';
  const hayIngresos = vista !== 'gastos';
  const principal = vista === 'ingresos' ? ingresos : gastos;
  const total = totalEntre(principal, inicio, fin);
  const previo = totalEntre(principal, anterior, inicio);
  const palabra = vista === 'ingresos' ? 'ingresos' : 'gastos';
  const comparacion = esActual || vista === 'ambos' ? ''
    : previo === 0 ? `Sin ${palabra} en el período anterior`
    : total === previo ? 'Igual que el período anterior'
    : `${Math.round(Math.abs(total - previo) / previo * 100)}% ${total > previo ? 'más' : 'menos'} que el período anterior (${plata(previo, moneda)})`;

  document.querySelectorAll<HTMLButtonElement>('#vistas-graf button').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.vista === vista));
  });
  const chip = $<HTMLButtonElement>('filtro-cat');
  chip.hidden = categoria === null;
  if (categoria !== null) chip.textContent = `Solo ${nombreCategoria(categoria === SIN_CATEGORIA ? null : categoria, nombres)} ✕`;
  $('etiqueta-graf').textContent = vista === 'ambos' ? 'Ingresos y gastos' : vista === 'ingresos' ? 'Ingresos' : 'Gastos';
  $('total-graf').hidden = vista === 'ambos';
  $('total-graf').textContent = plata(total, moneda);
  $('comparacion-graf').textContent = comparacion;
  $('comparacion-graf').hidden = comparacion === '';
  const leyenda = $('leyenda-graf');
  leyenda.hidden = vista !== 'ambos';
  if (vista === 'ambos') {
    const par = (clase: string, rotulo: string, monto: number) => Object.assign(crear('span', `${rotulo} ${plata(monto, moneda)}`), { className: clase });
    leyenda.replaceChildren(par('de-ingresos', 'Ingresos', totalEntre(ingresos, inicio, fin)), par('de-gastos', 'Gastos', totalEntre(gastos, inicio, fin)));
  }

  const serieDe = (lista: typeof gastos) => (esActual ? barrasDiarias(lista, inicio, fin) : barras(lista, periodo, inicio));
  const series: Serie[] = [];
  if (hayIngresos) series.push({ clase: 'ingreso', barras: serieDe(ingresos) });
  if (hayGastos) series.push({ clase: 'gasto', barras: serieDe(gastos) });
  dibujarBarras(series, moneda, vista === 'ingresos' ? 'Sin ingresos en este período' : vista === 'ambos' ? 'Sin movimientos en este período' : 'Sin gastos en este período');
  $('grafico-tiempo').setAttribute('aria-label', vista === 'ambos'
    ? `Ingresos y gastos por ${periodo === 'anio' ? 'mes' : 'día'}`
    : `${vista === 'ingresos' ? 'Ingresos' : 'Gastos'} por ${periodo === 'anio' ? 'mes' : 'día'}, total ${plata(total, moneda)}`);

  const finPeriodo = cerrado ? cerrado.hasta : esActual ? (reinicioMensual(bd.leer(app.db, 'reinicio_mensual')) ? new Date(ahora.getFullYear(), ahora.getMonth() + 1, 1) : null) : fin;
  const totalGastos = totalEntre(gastos, inicio, fin);
  const r = hayGastos && totalGastos > 0 ? ritmo(totalGastos, inicio, ahora, finPeriodo) : null;
  $('ritmo-graf').hidden = r === null;
  if (r) {
    const cierre = esActual || periodo === 'mes' ? 'el mes' : periodo === 'semana' ? 'la semana' : 'el año';
    const enCurso = finPeriodo === null || ahora.getTime() < finPeriodo.getTime();
    $('ritmo-promedio').textContent = `${enCurso ? 'Gastás' : 'Gastaste'} ${plata(Math.round(r.porDia), moneda)} por día en promedio`;
    $('ritmo-proyeccion').textContent = r.proyeccion === null ? '' : `A este ritmo cerrás ${cierre} en ${plata(Math.round(r.proyeccion), moneda)}`;
    $('ritmo-proyeccion').hidden = r.proyeccion === null;
  }

  const ultimoMes = new Date(Math.min(ahora.getTime(), fin.getTime() - 1));
  const meses = netoPorMes(ingresos, gastosTodos, new Date(ultimoMes.getFullYear(), ultimoMes.getMonth(), 1));
  const ingresosPeriodo = totalEntre(ingresos, inicio, fin);
  const gastosPeriodo = totalEntre(gastosTodos, inicio, fin);
  const neto = Math.round((ingresosPeriodo - gastosPeriodo) * 100) / 100;
  const netoTotal = $('neto-total');
  netoTotal.textContent = `${neto < 0 ? '-' : ''}${plata(Math.abs(neto), moneda)}`;
  netoTotal.className = `total ${neto > 0 ? 'positivo' : neto < 0 ? 'negativo' : ''}`.trim();
  $('neto-nota').textContent = `Ingresos ${plata(ingresosPeriodo, moneda)} menos gastos ${plata(gastosPeriodo, moneda)}`;
  dibujarNeto(meses, moneda);
  $('grafico-neto').setAttribute('aria-label', `Lo que sobró por mes, últimos ${meses.length} meses`);

  if (hayGastos && (esActual ? !cerrado : periodo === 'mes')) {
    const mesDelPresupuesto = esActual ? inicioPeriodo('mes', ahora) : inicio;
    const hay = dibujarPresupuesto('presupuesto-graf', 'presupuesto-graf-titulo', gastosDe(todos, yo, 'ARS'), nombres, mesDelPresupuesto);
    $('presupuesto-graf-pista').hidden = hay;
  } else {
    $('presupuesto-graf-pista').hidden = true;
    $('presupuesto-graf').hidden = true;
    $('presupuesto-graf-titulo').hidden = true;
  }

  $('categorias-titulo').hidden = !hayGastos;
  $('categorias-graf').hidden = !hayGastos;
  const cats = hayGastos ? porCategoria(gastosTodos, inicio, fin) : [];
  const totalCats = totalEntre(gastosTodos, inicio, fin);
  $('categorias-graf').replaceChildren(...cats.map((c) => {
    const clave = c.categoria === null || !nombres.has(c.categoria) ? SIN_CATEGORIA : c.categoria;
    const li = crear('li');
    li.className = clave === categoria ? 'fila-cat sel' : 'fila-cat';
    const boton = crear('button');
    boton.className = 'fila-cat-boton';
    boton.setAttribute('aria-pressed', String(clave === categoria));
    const fila = crear('div');
    const parte = totalCats > 0 ? (c.total / totalCats) * 100 : 0;
    const nombre = nombreCategoria(c.categoria, nombres);
    boton.setAttribute('aria-label', `Ver solo ${nombre}`);
    fila.append(crear('span', nombre), crear('span', `${plata(c.total, moneda)} · ${Math.round(parte)}%`));
    const barra = svg('svg', { 'aria-hidden': 'true' });
    barra.append(
      svg('rect', { class: 'pista', width: '100%', height: 8, rx: 4 }),
      svg('rect', { class: 'relleno', width: `${Math.max(parte, 1)}%`, height: 8, rx: 4 }),
    );
    boton.append(fila, barra);
    boton.onclick = () => { grafico.categoria = clave === grafico.categoria ? null : clave; dibujarGraficos(); };
    li.append(boton);
    return li;
  }));
  if (hayGastos && !cats.length) $('categorias-graf').replaceChildren(Object.assign(crear('li', 'Sin gastos en este período.'), { className: 'vacio' }));

  const tipoGrande = vista === 'ingresos' ? 'ingreso' : 'gasto';
  $('grandes-titulo').textContent = tipoGrande === 'ingreso' ? 'Ingresos más grandes' : 'Gastos más grandes';
  const grandes = mayoresMovimientos(todos, yo, tipoGrande, moneda, inicio, fin, tipoGrande === 'gasto' ? categoria : null);
  $('grandes-titulo').hidden = grandes.length === 0;
  $('grandes-graf').hidden = grandes.length === 0;
  $('grandes-graf').replaceChildren(...grandes.map((m) => filaMovimiento(m, yo, nombres, () => abrirDetalle(m.id), true)));

  const comercios = hayGastos ? comerciosFrecuentes(todos, yo, moneda, inicio, fin, categoria) : [];
  $('comercios-titulo').hidden = comercios.length === 0;
  $('comercios-graf').hidden = comercios.length === 0;
  $('comercios-graf').replaceChildren(...comercios.map((c) => {
    const li = crear('li');
    li.className = 'fila-cat';
    const fila = crear('div');
    const veces = crear('small', `${c.veces} ${c.veces === 1 ? 'vez' : 'veces'}`);
    const izquierda = crear('span', c.nombre);
    izquierda.append(veces);
    fila.append(izquierda, crear('span', plata(c.total, moneda)));
    li.append(fila);
    return li;
  }));
}

export function iniciarGraficos() {
  document.querySelectorAll<HTMLButtonElement>('#periodos button').forEach((b) => {
    b.onclick = () => {
      grafico.periodo = b.dataset.periodo as Periodo | 'actual';
      grafico.atras = 0;
      grafico.inicio = inicioPeriodo(grafico.periodo === 'actual' ? 'mes' : grafico.periodo, new Date());
      dibujarGraficos();
    };
  });
  $('anterior').onclick = () => {
    if (grafico.periodo === 'actual') grafico.atras += 1;
    else grafico.inicio = sumarPeriodo(grafico.periodo, grafico.inicio, -1);
    dibujarGraficos();
  };
  $('siguiente').onclick = () => {
    if (grafico.periodo === 'actual') grafico.atras = Math.max(0, grafico.atras - 1);
    else grafico.inicio = sumarPeriodo(grafico.periodo, grafico.inicio, 1);
    dibujarGraficos();
  };
  document.querySelectorAll<HTMLButtonElement>('#vistas-graf button').forEach((b) => {
    b.onclick = () => {
      grafico.vista = b.dataset.vista as VistaGrafico;
      if (grafico.vista !== 'gastos') grafico.categoria = null;
      dibujarGraficos();
    };
  });
  $('filtro-cat').onclick = () => { grafico.categoria = null; dibujarGraficos(); };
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
    if (sentido !== 0) $(sentido < 0 ? 'anterior' : 'siguiente').click();
  });
  $('moneda').onchange = () => { grafico.moneda = $<HTMLSelectElement>('moneda').value; dibujarGraficos(); };
}
