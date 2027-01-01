import initSqlJs from 'sql.js';
import wasm from 'sql.js/dist/sql-wasm-browser.wasm?url';
import './estilo.css';
import { cargarArchivo, cargarBoveda } from './almacen';
import { app, error, estado, limpiarEstado, persistir } from './contexto';
import * as bd from './db';
import { desbloquear, iniciarCifrado } from './vistas/cifrado';
import { $, etiquetaDia, horaDe } from './dom';
import { preferencias, usuarioDesdeToken } from './logica';
import { sincronizar, sincronizarAlVolver } from './sincronizar';
import { dibujarCategorias, iniciarAjustes } from './vistas/ajustes';
import { dibujarPapelera, iniciarPapelera } from './vistas/papelera';
import { dibujarReglas, iniciarReglas } from './vistas/reglas';
import { dibujarDeudas, iniciarDeudas } from './vistas/deudas';
import { iniciarConteo } from './vistas/conteo';
import { dibujarGraficos, iniciarGraficos } from './vistas/graficos';
import { iniciarDetalle, repintarDetalle } from './vistas/detalle';
import { abrirCategorizar, iniciarCategorizar } from './vistas/categorizar';
import { dibujarAhorros, iniciarAhorros } from './vistas/ahorros';
import { dibujarMetas, iniciarMetas } from './vistas/metas';
import { iniciarRevision } from './vistas/revision';
import { dibujarMovimientos, iniciarMovimientos } from './vistas/movimientos';
import { iniciarManual } from './vistas/manual';
import { vaciarPapeleraVieja } from './dbpapelera';
import { actualizarPeriodos } from './dbperiodos';
import { iniciarHojas } from './hojas';
import { dibujarResumen, iniciarResumen } from './vistas/resumen';
import { iniciarTopes, revisarMesNuevo } from './vistas/topes';

function dibujarTodo() {
  const y = window.scrollY;
  preferencias.cargasBancariasIngreso = app.db ? bd.leer(app.db, 'cargas_ingreso') !== '0' : true;
  if (actualizarPeriodos(app.db, new Date()) || vaciarPapeleraVieja(app.db, new Date())) void persistir();
  dibujarUltimaSync();
  dibujarResumen();
  dibujarDeudas();
  dibujarMovimientos();
  dibujarGraficos();
  dibujarMetas();
  dibujarAhorros();
  dibujarCategorias();
  dibujarPapelera();
  dibujarReglas();
  repintarDetalle();
  window.scrollTo(0, y);
}

function dibujarUltimaSync() {
  const ultima = bd.leer(app.db, 'ultima');
  const cuando = ultima ? new Date(ultima) : null;
  $('ultima-sync').hidden = !cuando;
  $('ultima-sync').textContent = cuando ? `Última sincronización: ${etiquetaDia(cuando)}, ${horaDe(cuando)}` : '';
}

const TITULOS: Record<string, string> = { resumen: 'Resumen', movs: 'Movimientos', graf: 'Gráficos', metas: 'Metas', ajustes: 'Ajustes' };

function mostrar(vista: string) {
  if (!app.ocupado) limpiarEstado();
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
  const boveda = await cargarBoveda();
  app.db = new SQL.Database(boveda ? await desbloquear(boveda) : await cargarArchivo());
  if (bd.preparar(app.db)) await persistir();
  void navigator.storage?.persist?.();
  $<HTMLInputElement>('usuario').value = bd.leer(app.db, 'usuario');
  app.refrescar = dibujarTodo;
  app.refrescar();

  iniciarHojas();
  iniciarMovimientos();
  iniciarResumen(abrirCategorizar, () => mostrar('movs'), () => mostrar('metas'));
  iniciarDetalle();
  iniciarAjustes();
  iniciarPapelera();
  iniciarMetas();
  iniciarAhorros();
  iniciarRevision();
  iniciarReglas();
  iniciarDeudas();
  iniciarConteo();
  iniciarTopes();
  iniciarManual();
  iniciarCategorizar();
  iniciarCifrado();
  document.querySelectorAll<HTMLButtonElement>('#barra button').forEach((b) => { b.onclick = () => mostrar(b.dataset.vista!); });
  app.irA = mostrar;
  iniciarGraficos();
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
  $('restaurar').onclick = () => $('importar').click();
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
  void revisarMesNuevo();
  document.addEventListener('visibilitychange', () => { void sincronizarAlVolver(); });
  await sincronizar();
}

iniciar().catch(error);
