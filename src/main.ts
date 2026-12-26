import initSqlJs, { type Database } from 'sql.js';
import wasm from 'sql.js/dist/sql-wasm-browser.wasm?url';
import './estilo.css';
import { cargarArchivo, guardarArchivo } from './almacen';
import * as bd from './db';
import { cuenta, mesDe, tipoDe, totales, usuarioDesdeToken, type Tipo } from './logica';
import { buscarMovimientos, desdeCuando } from './mp';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const crear = (etiqueta: string, texto = '') => Object.assign(document.createElement(etiqueta), { textContent: texto });
const plata = (n: number, moneda: string) => {
  try { return n.toLocaleString('es-AR', { style: 'currency', currency: moneda }); }
  catch { return `${moneda} ${n.toFixed(2)}`; }
};

let db: Database;
let ocupado = false;

const persistir = () => guardarArchivo(db.export());
const estado = (texto: string) => { $('estado').textContent = texto; };
const error = (e: unknown) => estado(
  e instanceof TypeError ? 'No se pudo conectar. Revisá tu internet e intentá de nuevo.'
    : e instanceof Error ? e.message : String(e));

function dibujar() {
  const yo = bd.leer(db, 'usuario');
  const todos = bd.listar(db);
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

  $('lista').replaceChildren(...delMes.filter(cuenta).map((m) => {
    const li = crear('li');
    const arriba = crear('div');
    arriba.append(crear('span', m.descripcion || m.operacion), crear('strong', plata(m.monto - m.devuelto, m.moneda)));
    const tipo = document.createElement('select');
    for (const t of ['gasto', 'ingreso', 'neutro']) tipo.add(new Option(t, t, false, t === tipoDe(m, yo)));
    tipo.onchange = async () => {
      bd.clasificar(db, m.id, tipo.value as Tipo);
      dibujar();
      await persistir().catch(error);
    };
    const abajo = crear('div');
    abajo.append(crear('small', `${new Date(m.fecha).toLocaleDateString('es-AR')} · ${m.operacion}`), tipo);
    li.append(arriba, abajo);
    return li;
  }));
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
    dibujar();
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
  bd.crearTablas(db);
  void navigator.storage?.persist?.();
  $<HTMLInputElement>('usuario').value = bd.leer(db, 'usuario');
  dibujar();

  $('mes').onchange = dibujar;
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
    dibujar();
    await sincronizar();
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
      dibujar();
      estado(`Copia restaurada: ${n} movimientos.`);
    } catch (e) { error(e); }
    campo.value = '';
  };
  document.querySelectorAll<HTMLButtonElement>('button, #importar').forEach((b) => { b.disabled = false; });

  estado('Listo.');
  await sincronizar();
}

iniciar().catch(error);
