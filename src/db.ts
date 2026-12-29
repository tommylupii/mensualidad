import type { Database } from 'sql.js';
import { guardarEnPapelera, listarPapeleraCruda, restaurarPapelera } from './dbpapelera';
import { listarAhorros, listarMarcas, restaurarAhorros } from './dbahorros';
import { listarAportes, listarDescartes, listarMetas, restaurarMetas } from './dbmetas';
import { listarPeriodosCrudos, restaurarPeriodos } from './dbperiodos';
import { listarDeudas, listarDescartesDeuda, listarPagos, restaurarDeudas } from './dbdeudas';
import { guardarRegla, listarReglas, nombresPorClave, restaurarReglas } from './dbreglas';
import { claveDescripcion, cuenta, esGastoPendiente, normalizarTipo, tipoDe, type Movimiento, type Tipo } from './logica';

const COLUMNAS = ['id', 'fuente', 'fecha', 'monto', 'devuelto', 'moneda', 'estado',
  'operacion', 'medio', 'pagador', 'cobrador', 'descripcion', 'categoria', 'tipoUsuario'] as const;

const VERSION = 12;

export interface Categoria { id: string; nombre: string }

export const CATEGORIAS_INICIALES: [string, string][] = [
  ['supermercado', 'Supermercado'], ['comidas', 'Comidas y salidas'], ['transporte', 'Transporte'],
  ['servicios', 'Servicios'], ['suscripciones', 'Suscripciones'], ['salud', 'Salud'],
  ['ocio', 'Ocio'], ['ropa', 'Ropa'], ['hogar', 'Hogar'], ['educacion', 'Educación'], ['otros', 'Otros'],
];

export function preparar(db: Database): boolean {
  db.run(`CREATE TABLE IF NOT EXISTS movimientos (
    id TEXT PRIMARY KEY, fuente TEXT, fecha TEXT, monto REAL, devuelto REAL, moneda TEXT,
    estado TEXT, operacion TEXT, medio TEXT, pagador TEXT, cobrador TEXT, descripcion TEXT,
    categoria TEXT, tipoUsuario TEXT);
    CREATE TABLE IF NOT EXISTS config (clave TEXT PRIMARY KEY, valor TEXT);
    CREATE TABLE IF NOT EXISTS categorias (
    id TEXT PRIMARY KEY, nombre TEXT NOT NULL, orden INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS topes (
    categoria TEXT PRIMARY KEY, centavos INTEGER NOT NULL CHECK (centavos > 0));
    CREATE TABLE IF NOT EXISTS metas (
    id TEXT PRIMARY KEY, nombre TEXT NOT NULL, centavos INTEGER NOT NULL CHECK (centavos > 0),
    inicio TEXT NOT NULL, fin TEXT NOT NULL, frecuencia TEXT NOT NULL, inflacion REAL);
    CREATE TABLE IF NOT EXISTS aportes (
    id TEXT PRIMARY KEY, meta TEXT NOT NULL, fecha TEXT NOT NULL, centavos INTEGER NOT NULL CHECK (centavos > 0), movimiento TEXT);
    CREATE TABLE IF NOT EXISTS descartes (movimiento TEXT PRIMARY KEY);
    CREATE TABLE IF NOT EXISTS reglas (
    clave TEXT PRIMARY KEY, descripcion TEXT NOT NULL, categoria TEXT, nombre TEXT,
    CHECK (categoria IS NOT NULL OR nombre IS NOT NULL));
    CREATE TABLE IF NOT EXISTS deudas (
    id TEXT PRIMARY KEY, movimiento TEXT NOT NULL UNIQUE, persona TEXT NOT NULL,
    sentido TEXT NOT NULL CHECK (sentido IN ('debo','me_deben')), centavos INTEGER NOT NULL CHECK (centavos > 0));
    CREATE TABLE IF NOT EXISTS pagos_deuda (
    id TEXT PRIMARY KEY, deuda TEXT NOT NULL, fecha TEXT NOT NULL, centavos INTEGER NOT NULL CHECK (centavos > 0), movimiento TEXT);
    CREATE UNIQUE INDEX IF NOT EXISTS pago_movimiento ON pagos_deuda(movimiento) WHERE movimiento IS NOT NULL;
    CREATE TABLE IF NOT EXISTS eliminados (id TEXT PRIMARY KEY);
    CREATE TABLE IF NOT EXISTS descartes_deuda (deuda TEXT NOT NULL, movimiento TEXT NOT NULL, PRIMARY KEY (deuda, movimiento));
    CREATE TABLE IF NOT EXISTS periodos (desde TEXT NOT NULL, hasta TEXT NOT NULL, PRIMARY KEY (desde, hasta));
    CREATE TABLE IF NOT EXISTS ahorros (
    id TEXT PRIMARY KEY, nombre TEXT NOT NULL, centavos INTEGER NOT NULL CHECK (centavos > 0),
    frecuencia TEXT NOT NULL, inicio TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS papelera (id TEXT PRIMARY KEY, borrado TEXT NOT NULL, datos TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS ahorro_marcas (
    id TEXT PRIMARY KEY, ahorro TEXT NOT NULL, fecha TEXT NOT NULL, centavos INTEGER NOT NULL CHECK (centavos > 0));`);
  const version = Number(db.exec('PRAGMA user_version')[0].values[0][0]);
  if (version >= VERSION) return false;
  const columnas = db.exec('PRAGMA table_info(movimientos)')[0].values.map((f) => f[1]);
  if (!columnas.includes('categoria')) db.run('ALTER TABLE movimientos ADD COLUMN categoria TEXT');
  db.run("UPDATE movimientos SET tipoUsuario='traspaso' WHERE tipoUsuario='neutro'");
  if (Number(db.exec('SELECT COUNT(*) FROM categorias')[0].values[0][0]) === 0) {
    CATEGORIAS_INICIALES.forEach(([id, nombre], i) =>
      db.run('INSERT INTO categorias VALUES (?,?,?)', [id, nombre, i]));
  }
  const columnasAportes = db.exec('PRAGMA table_info(aportes)')[0].values.map((f) => f[1]);
  if (!columnasAportes.includes('movimiento')) db.run('ALTER TABLE aportes ADD COLUMN movimiento TEXT');
  db.run('CREATE UNIQUE INDEX IF NOT EXISTS aporte_movimiento ON aportes(movimiento) WHERE movimiento IS NOT NULL');
  aprenderReglas(db, leer(db, 'usuario'));
  db.run(`PRAGMA user_version = ${VERSION}`);
  return true;
}

export function listarEliminados(db: Database): Set<string> {
  const st = db.prepare('SELECT id FROM eliminados');
  const ids = new Set<string>();
  while (st.step()) ids.add(String(st.getAsObject().id));
  st.free();
  return ids;
}

export function eliminarMovimiento(db: Database, id: string, ahora = new Date()) {
  db.run('BEGIN');
  try {
    guardarEnPapelera(db, id, ahora);
    db.run('INSERT OR IGNORE INTO eliminados VALUES (?)', [id]);
    db.run('DELETE FROM movimientos WHERE id=?', [id]);
    db.run('UPDATE aportes SET movimiento=NULL WHERE movimiento=?', [id]);
    db.run('UPDATE pagos_deuda SET movimiento=NULL WHERE movimiento=?', [id]);
    db.run('DELETE FROM descartes WHERE movimiento=?', [id]);
    db.run('DELETE FROM descartes_deuda WHERE movimiento=?', [id]);
    db.run('DELETE FROM pagos_deuda WHERE deuda IN (SELECT id FROM deudas WHERE movimiento=?)', [id]);
    db.run('DELETE FROM descartes_deuda WHERE deuda IN (SELECT id FROM deudas WHERE movimiento=?)', [id]);
    db.run('DELETE FROM deudas WHERE movimiento=?', [id]);
    db.run('COMMIT');
  } catch (e) {
    db.run('ROLLBACK');
    throw e;
  }
}

export function guardar(db: Database, todos: Movimiento[]) {
  const fuera = listarEliminados(db);
  const movs = fuera.size ? todos.filter((m) => !fuera.has(m.id)) : todos;
  const cambios = COLUMNAS.filter((c) => c !== 'id' && c !== 'tipoUsuario' && c !== 'categoria')
    .map((c) => `${c}=excluded.${c}`).join(', ');
  const st = db.prepare(`INSERT INTO movimientos (${COLUMNAS.join(',')})
    VALUES (${COLUMNAS.map(() => '?').join(',')})
    ON CONFLICT(id) DO UPDATE SET ${cambios},
      tipoUsuario=COALESCE(excluded.tipoUsuario, movimientos.tipoUsuario),
      categoria=COALESCE(excluded.categoria, movimientos.categoria)`);
  db.run('BEGIN');
  try {
    for (const m of movs) st.run(COLUMNAS.map((c) => m[c] ?? null));
    db.run('COMMIT');
  } catch (e) {
    db.run('ROLLBACK');
    throw e;
  } finally {
    st.free();
  }
}

function listarCrudos(db: Database): Movimiento[] {
  const st = db.prepare('SELECT * FROM movimientos');
  const filas: Movimiento[] = [];
  while (st.step()) {
    const m = st.getAsObject() as unknown as Movimiento;
    m.tipoUsuario = normalizarTipo(m.tipoUsuario);
    filas.push(m);
  }
  st.free();
  return filas.sort((a, b) => Date.parse(b.fecha) - Date.parse(a.fecha));
}

export function listar(db: Database): Movimiento[] {
  const filas = listarCrudos(db);
  const nombres = nombresPorClave(db);
  if (nombres.size === 0) return filas;
  for (const m of filas) {
    const alias = nombres.get(claveDescripcion(m.descripcion ?? ''));
    if (alias) m.alias = alias;
  }
  return filas;
}

export function aplicarReglas(db: Database, yo: string, ids?: ReadonlySet<string>): string[] {
  const porClave = new Map(listarReglas(db).flatMap((r) => (r.categoria ? [[r.clave, r.categoria] as const] : [])));
  if (porClave.size === 0) return [];
  const validas = new Set(listarCategorias(db).map((c) => c.id));
  const porCategoria = new Map<string, string[]>();
  for (const m of listarCrudos(db)) {
    if ((ids && !ids.has(m.id)) || !esGastoPendiente(m, yo)) continue;
    const categoria = porClave.get(claveDescripcion(m.descripcion ?? ''));
    if (!categoria || !validas.has(categoria)) continue;
    porCategoria.set(categoria, [...(porCategoria.get(categoria) ?? []), m.id]);
  }
  for (const [categoria, grupo] of porCategoria) categorizarVarios(db, grupo, categoria);
  return [...porCategoria.values()].flat();
}

export function categorizarYRecordar(db: Database, yo: string, ids: string[], categoria: string): string[] {
  const elegidos = new Set(ids);
  const todos = listarCrudos(db);
  const muestras = new Map<string, string>();
  for (const m of todos) {
    const clave = claveDescripcion(m.descripcion ?? '');
    if (elegidos.has(m.id) && clave && !muestras.has(clave)) muestras.set(clave, m.descripcion ?? '');
  }
  for (const descripcion of muestras.values()) guardarRegla(db, descripcion, { categoria });
  categorizarVarios(db, ids, categoria);
  const afectados = todos
    .filter((m) => !elegidos.has(m.id) && muestras.has(claveDescripcion(m.descripcion ?? '')) && esGastoPendiente(m, yo))
    .map((m) => m.id);
  categorizarVarios(db, afectados, categoria);
  return afectados;
}

export function aprenderReglas(db: Database, yo: string) {
  const validas = new Set(listarCategorias(db).map((c) => c.id));
  const conCategoria = new Set(listarReglas(db).filter((r) => r.categoria).map((r) => r.clave));
  const grupos = new Map<string, { descripcion: string; votos: Map<string, { n: number; fecha: string }> }>();
  for (const m of listarCrudos(db)) {
    const clave = claveDescripcion(m.descripcion ?? '');
    if (!clave || conCategoria.has(clave) || !m.categoria || !validas.has(m.categoria)) continue;
    if (!cuenta(m) || tipoDe(m, yo) !== 'gasto') continue;
    const grupo = grupos.get(clave) ?? { descripcion: m.descripcion ?? '', votos: new Map() };
    const voto = grupo.votos.get(m.categoria) ?? { n: 0, fecha: '' };
    voto.n += 1;
    if (m.fecha > voto.fecha) voto.fecha = m.fecha;
    grupo.votos.set(m.categoria, voto);
    grupos.set(clave, grupo);
  }
  for (const grupo of grupos.values()) {
    const [categoria] = [...grupo.votos].sort((a, b) => b[1].n - a[1].n || (a[1].fecha < b[1].fecha ? 1 : -1))[0];
    guardarRegla(db, grupo.descripcion, { categoria });
  }
}

export interface DatosManual { tipo: 'gasto' | 'ingreso'; centavos: number; descripcion: string; fecha: string }

function validarManual(d: DatosManual) {
  if (d.tipo !== 'gasto' && d.tipo !== 'ingreso') throw new Error('El tipo no es válido.');
  if (!Number.isSafeInteger(d.centavos) || d.centavos <= 0) throw new Error('El monto no es válido.');
  if (!d.descripcion.trim()) throw new Error('Escribí una descripción.');
  if (!Number.isFinite(Date.parse(d.fecha))) throw new Error('La fecha no es válida.');
}

export function crearManual(db: Database, yo: string, d: DatosManual, categoria: string | null = null): string {
  validarManual(d);
  const id = `mano:${crypto.randomUUID()}`;
  guardar(db, [{
    id, fuente: 'manual', fecha: d.fecha, monto: d.centavos / 100, devuelto: 0, moneda: 'ARS', estado: 'approved',
    operacion: 'manual', medio: '', pagador: d.tipo === 'gasto' ? yo : '', cobrador: d.tipo === 'ingreso' ? yo : '',
    descripcion: d.descripcion.trim().slice(0, 80), categoria: null, tipoUsuario: d.tipo,
  }]);
  if (d.tipo === 'gasto' && categoria) categorizarYRecordar(db, yo, [id], categoria);
  else aplicarReglas(db, yo, new Set([id]));
  return id;
}

export function actualizarManual(db: Database, yo: string, id: string, d: DatosManual) {
  validarManual(d);
  const fuente = db.exec('SELECT fuente FROM movimientos WHERE id=?', [id])[0]?.values[0]?.[0];
  if (fuente !== 'manual') throw new Error('Solo se pueden cambiar los movimientos cargados a mano.');
  db.run('UPDATE movimientos SET fecha=?, monto=?, descripcion=?, tipoUsuario=?, pagador=?, cobrador=? WHERE id=?',
    [d.fecha, d.centavos / 100, d.descripcion.trim().slice(0, 80), d.tipo, d.tipo === 'gasto' ? yo : '', d.tipo === 'ingreso' ? yo : '', id]);
}

export function clasificar(db: Database, id: string, tipo: Tipo | null) {
  db.run('UPDATE movimientos SET tipoUsuario=? WHERE id=?', [tipo, id]);
}

export function categorizar(db: Database, id: string, categoria: string | null) {
  db.run('UPDATE movimientos SET categoria=? WHERE id=?', [categoria, id]);
}

export function categorizarVarios(db: Database, ids: string[], categoria: string | null) {
  db.run('BEGIN');
  try {
    const st = db.prepare('UPDATE movimientos SET categoria=? WHERE id=?');
    for (const id of ids) st.run([categoria, id]);
    st.free();
    db.run('COMMIT');
  } catch (e) {
    db.run('ROLLBACK');
    throw e;
  }
}

export function listarCategorias(db: Database): Categoria[] {
  const st = db.prepare('SELECT id, nombre FROM categorias');
  const filas: Categoria[] = [];
  while (st.step()) filas.push(st.getAsObject() as unknown as Categoria);
  st.free();
  return filas.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' }));
}

function nombreLibre(db: Database, nombre: string, excepto = ''): string {
  const limpio = nombre.trim().slice(0, 40);
  if (!limpio) throw new Error('Poné un nombre para la categoría.');
  const repetido = listarCategorias(db).some((c) => c.id !== excepto && c.nombre.toLowerCase() === limpio.toLowerCase());
  if (repetido) throw new Error('Ya existe una categoría con ese nombre.');
  return limpio;
}

export function crearCategoria(db: Database, nombre: string): Categoria {
  const limpio = nombreLibre(db, nombre);
  const id = `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const orden = Number(db.exec('SELECT COALESCE(MAX(orden), -1) + 1 FROM categorias')[0].values[0][0]);
  db.run('INSERT INTO categorias VALUES (?,?,?)', [id, limpio, orden]);
  return { id, nombre: limpio };
}

export function renombrarCategoria(db: Database, id: string, nombre: string) {
  db.run('UPDATE categorias SET nombre=? WHERE id=?', [nombreLibre(db, nombre, id), id]);
}

export function listarTopes(db: Database): Map<string, number> {
  const st = db.prepare('SELECT categoria, centavos FROM topes');
  const topes = new Map<string, number>();
  while (st.step()) {
    const f = st.getAsObject() as { categoria: string; centavos: number };
    topes.set(f.categoria, f.centavos);
  }
  st.free();
  return topes;
}

export function fijarTope(db: Database, categoria: string, centavos: number | null) {
  if (centavos === null) {
    db.run('DELETE FROM topes WHERE categoria=?', [categoria]);
    return;
  }
  if (!Number.isSafeInteger(centavos) || centavos <= 0) throw new Error('El tope tiene que ser mayor que cero.');
  if (!listarCategorias(db).some((c) => c.id === categoria)) throw new Error('La categoría no existe.');
  db.run('INSERT INTO topes VALUES (?,?) ON CONFLICT(categoria) DO UPDATE SET centavos=excluded.centavos',
    [categoria, centavos]);
}

export function borrarCategoria(db: Database, id: string) {
  db.run('UPDATE movimientos SET categoria=NULL WHERE categoria=?', [id]);
  db.run('DELETE FROM topes WHERE categoria=?', [id]);
  db.run('DELETE FROM reglas WHERE categoria=? AND nombre IS NULL', [id]);
  db.run('UPDATE reglas SET categoria=NULL WHERE categoria=?', [id]);
  db.run('DELETE FROM categorias WHERE id=?', [id]);
}

export function leer(db: Database, clave: string): string {
  return String(db.exec('SELECT valor FROM config WHERE clave=?', [clave])[0]?.values[0]?.[0] ?? '');
}

export function escribir(db: Database, clave: string, valor: string) {
  db.run('INSERT INTO config VALUES (?,?) ON CONFLICT(clave) DO UPDATE SET valor=excluded.valor', [clave, valor]);
}

export function exportar(db: Database): string {
  const topes = [...listarTopes(db)].map(([categoria, centavos]) => ({ categoria, centavos }));
  return JSON.stringify({
    app: 'mensualidad', version: 11, categorias: listarCategorias(db), topes, metas: listarMetas(db),
    aportes: listarAportes(db), descartes: [...listarDescartes(db)], reglas: listarReglas(db),
    deudas: listarDeudas(db), pagosDeuda: listarPagos(db), descartesDeuda: [...listarDescartesDeuda(db)], eliminados: [...listarEliminados(db)], periodos: listarPeriodosCrudos(db),
    ahorros: listarAhorros(db), ahorroMarcas: listarMarcas(db), papelera: listarPapeleraCruda(db), movimientos: listarCrudos(db),
  });
}

function aMovimiento(m: any): Movimiento {
  if (typeof m?.id !== 'string' || typeof m.monto !== 'number' || typeof m.fecha !== 'string') {
    throw new Error('La copia está dañada.');
  }
  const texto = (v: unknown) => (typeof v === 'string' ? v : '');
  return {
    id: m.id,
    fuente: texto(m.fuente) || 'mercadopago',
    fecha: m.fecha,
    monto: m.monto,
    devuelto: Number(m.devuelto ?? 0),
    moneda: texto(m.moneda) || 'ARS',
    estado: texto(m.estado),
    operacion: texto(m.operacion),
    medio: texto(m.medio),
    pagador: texto(m.pagador),
    cobrador: texto(m.cobrador),
    descripcion: texto(m.descripcion),
    categoria: typeof m.categoria === 'string' ? m.categoria : null,
    tipoUsuario: normalizarTipo(m.tipoUsuario),
  };
}

export function importar(db: Database, texto: string): number {
  const copia = JSON.parse(texto);
  if (copia?.app !== 'mensualidad' || !Array.isArray(copia.movimientos)) {
    throw new Error('El archivo no es una copia de Mensualidad.');
  }
  const movs = copia.movimientos.map(aMovimiento);
  for (const id of (Array.isArray(copia.eliminados) ? copia.eliminados : []) as unknown[]) {
    if (typeof id === 'string') eliminarMovimiento(db, id);
  }
  const categorias: Categoria[] = Array.isArray(copia.categorias)
    ? copia.categorias.filter((c: any) => typeof c?.id === 'string' && typeof c.nombre === 'string')
    : [];
  guardar(db, movs);
  const orden = Number(db.exec('SELECT COALESCE(MAX(orden), -1) + 1 FROM categorias')[0].values[0][0]);
  categorias.forEach((c, i) =>
    db.run('INSERT OR IGNORE INTO categorias VALUES (?,?,?)', [c.id, c.nombre.slice(0, 40), orden + i]));
  const existentes = new Set(listarCategorias(db).map((c) => c.id));
  const topes: unknown[] = Array.isArray(copia.topes) ? copia.topes : [];
  for (const t of topes as any[]) {
    if (typeof t?.categoria === 'string' && existentes.has(t.categoria) && Number.isSafeInteger(t.centavos) && t.centavos > 0) {
      db.run('INSERT OR IGNORE INTO topes VALUES (?,?)', [t.categoria, t.centavos]);
    }
  }
  restaurarMetas(db, copia.metas, copia.aportes, copia.descartes);
  restaurarReglas(db, copia.reglas);
  restaurarDeudas(db, copia.deudas, copia.pagosDeuda, copia.descartesDeuda);
  restaurarPeriodos(db, copia.periodos);
  restaurarAhorros(db, copia.ahorros, copia.ahorroMarcas);
  restaurarPapelera(db, copia.papelera);
  aprenderReglas(db, leer(db, 'usuario'));
  return movs.length;
}
