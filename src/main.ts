import initSqlJs from 'sql.js';
import wasm from 'sql.js/dist/sql-wasm-browser.wasm?url';
import './estilo.css';
import { cargarArchivo } from './almacen';
import { app, error, estado, persistir } from './contexto';
import * as bd from './db';
import { $ } from './dom';
import { inicioPeriodo, sumarPeriodo, usuarioDesdeToken, type Periodo } from './logica';
import { sincronizar } from './sincronizar';
import { dibujarCategorias } from './vistas/ajustes';
import { dibujarGraficos, grafico } from './vistas/graficos';
import { iniciarDetalle, repintarDetalle } from './vistas/detalle';
import { dibujarMovimientos, iniciarMovimientos } from './vistas/movimientos';

function dibujarTodo() {
  const y = window.scrollY;
  dibujarMovimientos();
  dibujarGraficos();
  dibujarCategorias();
  repintarDetalle();
  window.scrollTo(0, y);
}

const TITULOS: Record<string, string> = { movs: 'Movimientos', graf: 'Gráficos', ajustes: 'Ajustes' };

function mostrar(vista: string) {
  for (const id of Object.keys(TITULOS)) $(`vista-${id}`).hidden = id !== vista;
  document.querySelectorAll<HTMLButtonElement>('#barra button').forEach((b) => {
    if (b.dataset.vista === vista) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
  $('titulo').textContent = TITULOS[vista];
  if (vista === 'graf') dibujarGraficos();
  window.scrollTo(0, 0);
}

async function iniciar() {
  const SQL = await initSqlJs({ locateFile: () => wasm });
  app.db = new SQL.Database(await cargarArchivo());
  if (bd.preparar(app.db)) await persistir();
  void navigator.storage?.persist?.();
  $<HTMLInputElement>('usuario').value = bd.leer(app.db, 'usuario');
  app.refrescar = dibujarTodo;
  app.refrescar();

  iniciarMovimientos();
  iniciarDetalle();
  document.querySelectorAll<HTMLButtonElement>('#barra button').forEach((b) => { b.onclick = () => mostrar(b.dataset.vista!); });
  app.irA = mostrar;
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
      usuarioDesdeToken(nuevo || bd.leer(app.db, 'token'));
    if (nuevo) bd.escribir(app.db, 'token', nuevo);
    bd.escribir(app.db, 'usuario', usuario);
    bd.escribir(app.db, 'ultima', '');
    $<HTMLInputElement>('token').value = '';
    $<HTMLInputElement>('usuario').value = usuario;
    await persistir().catch(error);
    app.refrescar();
    await sincronizar();
  };
  $('nueva-cat').onsubmit = (ev) => {
    ev.preventDefault();
    const campo = $<HTMLInputElement>('nombre-cat');
    try {
      bd.crearCategoria(app.db, campo.value);
    } catch (e) { return error(e); }
    campo.value = '';
    void persistir().catch(error);
    app.refrescar();
  };
  $('olvidar').onclick = async () => {
    bd.escribir(app.db, 'token', '');
    await persistir().then(() => estado('Token borrado.'), error);
  };
  $('exportar').onclick = async () => {
    const nombre = `mensualidad-copia-${new Date().toISOString().slice(0, 10)}.json`;
    const archivo = new File([bd.exportar(app.db)], nombre, { type: 'application/json' });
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
      const n = bd.importar(app.db, await campo.files![0].text());
      await persistir();
      app.refrescar();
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
