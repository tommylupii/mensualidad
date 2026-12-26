import initSqlJs, { type Database } from 'sql.js';
import wasm from 'sql.js/dist/sql-wasm-browser.wasm?url';
import './estilo.css';
import { cargarArchivo, guardarArchivo } from './almacen';
import * as bd from './db';
import {
  barras, cuenta, gastosDe, inicioPeriodo, mesDe, monedasDeGastos, porCategoria, sumarPeriodo,
  tipoDe, TIPOS, totales, totalEntre, usuarioDesdeToken, type Barra, type Periodo, type Tipo,
} from './logica';
import { buscarMovimientos, desdeCuando } from './mp';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const crear = (etiqueta: string, texto = '') => Object.assign(document.createElement(etiqueta), { textContent: texto });
const SVG = 'http://www.w3.org/2000/svg';
const svg = (tag: string, atributos: Record<string, string | number>, texto?: string) => {
  const e = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(atributos)) e.setAttribute(k, String(v));
  if (texto !== undefined) e.textContent = texto;
  return e;
};
const plata = (n: number, moneda: string) => {
  try { return n.toLocaleString('es-AR', { style: 'currency', currency: moneda }); }
  catch { return `${moneda} ${n.toFixed(2)}`; }
};
const fechaLarga = (d: Date, opciones: Intl.DateTimeFormatOptions) => d.toLocaleDateString('es-AR', opciones);

let db: Database;
let ocupado = false;
const grafico: { periodo: Periodo; inicio: Date; moneda: string } = {
  periodo: 'mes', inicio: inicioPeriodo('mes', new Date()), moneda: '',
};

const persistir = () => guardarArchivo(db.export());
const estado = (texto: string) => { $('estado').textContent = texto; };
const error = (e: unknown) => estado(
  e instanceof TypeError ? 'No se pudo conectar. Revisá tu internet e intentá de nuevo.'
    : e instanceof Error ? e.message : String(e));
const guardando = (accion: () => void) => {
  try { accion(); } catch (e) { error(e); return; }
  void persistir().catch(error);
};

function dibujarMovimientos() {
  const yo = bd.leer(db, 'usuario');
  const todos = bd.listar(db);
  const categorias = bd.listarCategorias(db);
  const select = $<HTMLSelectElement>('mes');
  const actual = mesDe(new Date().toISOString());
  const meses = [...new Set([actual, ...todos.map((m) => mesDe(m.fecha))])].sort().reverse();
  const elegido = meses.includes(select.value) ? select.value : actual;
  select.replaceChildren(...meses.map((m) => new Option(m, m, false, m === elegido)));
  const delMes = todos.filter((m) => mesDe(m.fecha) === elegido);

  $('totales').replaceChildren(...[...totales(delMes, yo)].flatMap(([moneda, t]) => [
    crear('p', `Ingresos: ${plata(t.ingresos, moneda)}`),
    crear('p', `Gastos: ${plata(t.gastos, moneda)}`),
    crear('p', `Ahorro: ${plata(t.ahorro, moneda)}`),
  ]));

  const soloSin = $<HTMLInputElement>('sin-categoria').checked;
  const visibles = delMes.filter(cuenta).filter((m) => !soloSin || (tipoDe(m, yo) === 'gasto' && !m.categoria));
  $('lista').replaceChildren(...visibles.map((m) => {
    const tipoActual = tipoDe(m, yo);
    const li = crear('li');
    const arriba = crear('div');
    arriba.append(crear('span', m.descripcion || m.operacion), crear('strong', plata(m.monto - m.devuelto, m.moneda)));

    const tipo = document.createElement('select');
    tipo.setAttribute('aria-label', 'Tipo');
    for (const t of TIPOS) tipo.add(new Option(t, t, false, t === tipoActual));
    tipo.onchange = () => {
      guardando(() => bd.clasificar(db, m.id, tipo.value as Tipo));
      dibujarMovimientos();
    };

    const abajo = crear('div');
    abajo.append(crear('small', `${fechaLarga(new Date(m.fecha), {})} · ${m.operacion}`), tipo);
    li.append(arriba, abajo);

    if (tipoActual === 'gasto') {
      const cat = document.createElement('select');
      cat.setAttribute('aria-label', 'Categoría');
      cat.add(new Option('Sin categoría', ''));
      for (const c of categorias) cat.add(new Option(c.nombre, c.id, false, c.id === m.categoria));
      cat.onchange = () => {
        guardando(() => bd.categorizar(db, m.id, cat.value || null));
        dibujarMovimientos();
      };
      const fila = crear('div');
      fila.append(crear('small', 'Categoría'), cat);
      li.append(fila);
    }
    return li;
  }));
}

function nombreCategoria(id: string | null, nombres: Map<string, string>) {
  return id === null ? 'Sin categoría' : nombres.get(id) ?? 'Sin categoría';
}

function dibujarBarras(barrasPeriodo: Barra[], moneda: string) {
  const W = 320, H = 150, arriba = 14, abajo = 18;
  const alto = H - arriba - abajo;
  const grafico = $('grafico-tiempo');
  const detalle = $('detalle-barra');
  const maximo = Math.max(...barrasPeriodo.map((b) => b.total), 0);
  const ancho = W / barrasPeriodo.length;
  const hueco = Math.min(4, ancho * 0.25);
  const hijos: Element[] = [];
  const seleccionables: SVGElement[] = [];
  const texto = (b: Barra) => {
    const dia = grafico.dataset.periodo === 'anio'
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
  hijos.push(svg('line', { class: 'eje', x1: 0, x2: W, y1: arriba + alto, y2: arriba + alto }));
  hijos.push(svg('text', { x: 0, y: 9 }, maximo > 0 ? `Máximo: ${plata(maximo, moneda)}` : 'Sin gastos en este período'));
  grafico.replaceChildren(...hijos);
  detalle.textContent = 'Tocá una barra para ver el detalle.';
}

function dibujarGraficos() {
  const yo = bd.leer(db, 'usuario');
  const todos = bd.listar(db);
  const monedas = monedasDeGastos(todos, yo);
  const selectMoneda = $<HTMLSelectElement>('moneda');
  if (!monedas.includes(grafico.moneda)) grafico.moneda = monedas[0] ?? 'ARS';
  selectMoneda.replaceChildren(...(monedas.length ? monedas : ['ARS']).map((m) => new Option(m, m, false, m === grafico.moneda)));
  selectMoneda.hidden = monedas.length < 2;

  const { periodo, inicio, moneda } = grafico;
  const fin = sumarPeriodo(periodo, inicio, 1);
  const anterior = sumarPeriodo(periodo, inicio, -1);
  const gastos = gastosDe(todos, yo, moneda);
  const nombres = new Map(bd.listarCategorias(db).map((c) => [c.id, c.nombre]));

  $('grafico-tiempo').dataset.periodo = periodo;
  $('rotulo').textContent = periodo === 'anio' ? String(inicio.getFullYear())
    : periodo === 'mes' ? fechaLarga(inicio, { month: 'long', year: 'numeric' })
    : `${fechaLarga(inicio, { day: 'numeric', month: 'short' })} – ${fechaLarga(new Date(fin.getTime() - 1), { day: 'numeric', month: 'short' })}`;
  $<HTMLButtonElement>('siguiente').disabled = fin.getTime() > Date.now();

  const total = totalEntre(gastos, inicio, fin);
  const previo = totalEntre(gastos, anterior, inicio);
  const comparacion = previo === 0 ? 'sin gastos en el período anterior'
    : total === previo ? 'igual que el período anterior'
    : `${Math.round(Math.abs(total - previo) / previo * 100)}% ${total > previo ? 'más' : 'menos'} que el período anterior (${plata(previo, moneda)})`;
  $('resumen-graf').textContent = `Gastos: ${plata(total, moneda)} · ${comparacion}`;

  const serie = barras(gastos, periodo, inicio);
  dibujarBarras(serie, moneda);
  $('grafico-tiempo').setAttribute('aria-label', `Gastos por ${periodo === 'anio' ? 'mes' : 'día'}, total ${plata(total, moneda)}`);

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
  if (!cats.length) $('categorias-graf').replaceChildren(crear('li', 'Sin gastos en este período.'));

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

function dibujarCategorias() {
  $('cats').replaceChildren(...bd.listarCategorias(db).map((c) => {
    const li = crear('li');
    const fila = crear('div');
    const acciones = crear('span');
    const renombrar = crear('button', 'Renombrar');
    renombrar.onclick = () => {
      const nuevo = prompt('Nuevo nombre', c.nombre);
      if (nuevo === null) return;
      guardando(() => bd.renombrarCategoria(db, c.id, nuevo));
      dibujarTodo();
    };
    const borrar = crear('button', 'Borrar');
    borrar.onclick = () => {
      if (!confirm(`¿Borrar "${c.nombre}"? Sus gastos quedan sin categoría.`)) return;
      guardando(() => bd.borrarCategoria(db, c.id));
      dibujarTodo();
    };
    acciones.append(renombrar, ' ', borrar);
    fila.append(crear('span', c.nombre), acciones);
    li.append(fila);
    return li;
  }));
}

function dibujarTodo() {
  dibujarMovimientos();
  dibujarGraficos();
  dibujarCategorias();
}

function mostrar(vista: 'movs' | 'graf') {
  $('vista-movs').hidden = vista !== 'movs';
  $('vista-graf').hidden = vista !== 'graf';
  $('ver-movs').setAttribute('aria-pressed', String(vista === 'movs'));
  $('ver-graf').setAttribute('aria-pressed', String(vista === 'graf'));
  if (vista === 'graf') dibujarGraficos();
}

async function sincronizar() {
  const token = bd.leer(db, 'token');
  if (!token) { estado('Cargá tu token en Ajustes.'); $<HTMLDetailsElement>('ajustes').open = true; return; }
  if (ocupado) return;
  ocupado = true;
  estado('Sincronizando…');
  try {
    const inicio = new Date();
    const movs = await buscarMovimientos(token, bd.leer(db, 'usuario'), desdeCuando(bd.leer(db, 'ultima')), inicio);
    if (bd.leer(db, 'token') !== token) return;
    bd.guardar(db, movs);
    bd.escribir(db, 'ultima', inicio.toISOString());
    await persistir();
    dibujarTodo();
    estado(`Sincronizado: ${movs.length} movimientos revisados.`);
  } catch (e) {
    error(e);
  } finally {
    ocupado = false;
  }
}

async function iniciar() {
  const SQL = await initSqlJs({ locateFile: () => wasm });
  db = new SQL.Database(await cargarArchivo());
  if (bd.preparar(db)) await persistir();
  void navigator.storage?.persist?.();
  $<HTMLInputElement>('usuario').value = bd.leer(db, 'usuario');
  dibujarTodo();

  $('mes').onchange = dibujarMovimientos;
  $('sin-categoria').onchange = dibujarMovimientos;
  $('ver-movs').onclick = () => mostrar('movs');
  $('ver-graf').onclick = () => mostrar('graf');
  $('periodo').onchange = () => {
    grafico.periodo = $<HTMLSelectElement>('periodo').value as Periodo;
    grafico.inicio = inicioPeriodo(grafico.periodo, new Date());
    dibujarGraficos();
  };
  $('anterior').onclick = () => { grafico.inicio = sumarPeriodo(grafico.periodo, grafico.inicio, -1); dibujarGraficos(); };
  $('siguiente').onclick = () => { grafico.inicio = sumarPeriodo(grafico.periodo, grafico.inicio, 1); dibujarGraficos(); };
  $('moneda').onchange = () => { grafico.moneda = $<HTMLSelectElement>('moneda').value; dibujarGraficos(); };
  $('sincronizar').onclick = sincronizar;
  $('config').onsubmit = async (ev) => {
    ev.preventDefault();
    const nuevo = $<HTMLInputElement>('token').value.trim();
    if (nuevo.startsWith('TEST-')) return estado('Ese es el token de prueba: usá el de producción.');
    const usuario = $<HTMLInputElement>('usuario').value.trim() ||
      usuarioDesdeToken(nuevo || bd.leer(db, 'token'));
    if (nuevo) bd.escribir(db, 'token', nuevo);
    bd.escribir(db, 'usuario', usuario);
    bd.escribir(db, 'ultima', '');
    $<HTMLInputElement>('token').value = '';
    $<HTMLInputElement>('usuario').value = usuario;
    await persistir().catch(error);
    dibujarTodo();
    await sincronizar();
  };
  $('nueva-cat').onsubmit = (ev) => {
    ev.preventDefault();
    const campo = $<HTMLInputElement>('nombre-cat');
    try {
      bd.crearCategoria(db, campo.value);
    } catch (e) { return error(e); }
    campo.value = '';
    void persistir().catch(error);
    dibujarTodo();
  };
  $('olvidar').onclick = async () => {
    bd.escribir(db, 'token', '');
    await persistir().then(() => estado('Token borrado.'), error);
  };
  $('exportar').onclick = async () => {
    const nombre = `mensualidad-copia-${new Date().toISOString().slice(0, 10)}.json`;
    const archivo = new File([bd.exportar(db)], nombre, { type: 'application/json' });
    if (navigator.canShare?.({ files: [archivo] })) {
      await navigator.share({ files: [archivo] }).catch((e) => { if (e.name !== 'AbortError') error(e); });
      return;
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(archivo);
    a.download = nombre;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  };
  $('importar').onchange = async () => {
    const campo = $<HTMLInputElement>('importar');
    try {
      const n = bd.importar(db, await campo.files![0].text());
      await persistir();
      dibujarTodo();
      estado(`Copia restaurada: ${n} movimientos.`);
    } catch (e) { error(e); }
    campo.value = '';
  };
  document.querySelectorAll<HTMLButtonElement>('button, #importar').forEach((b) => { b.disabled = false; });
  dibujarGraficos();

  estado('Listo.');
  await sincronizar();
}

iniciar().catch(error);
