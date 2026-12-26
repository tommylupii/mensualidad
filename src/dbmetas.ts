import type { Database } from 'sql.js';
import {
  FRECUENCIAS, diasEntre, fechaATexto, parseFecha, type Aporte, type Frecuencia, type Meta,
} from './metas';

export interface DatosMeta {
  nombre: string;
  centavos: number;
  fin: string;
  frecuencia: Frecuencia;
  inflacion: number | null;
}

const nuevoId = (prefijo: string) => `${prefijo}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

function validar(d: DatosMeta, inicio: Date): DatosMeta {
  const nombre = d.nombre.trim().slice(0, 40);
  if (!nombre) throw new Error('Poné un nombre para la meta.');
  if (!Number.isSafeInteger(d.centavos) || d.centavos <= 0) throw new Error('El monto tiene que ser mayor que cero.');
  const fin = parseFecha(d.fin);
  if (!fin) throw new Error('Elegí una fecha límite.');
  if (diasEntre(inicio, fin) <= 0) throw new Error('La fecha límite tiene que ser posterior al día de inicio.');
  if (!FRECUENCIAS.includes(d.frecuencia)) throw new Error('Elegí cada cuánto ahorrar.');
  const inflacion = d.inflacion === null || d.inflacion === 0 ? null : d.inflacion;
  if (inflacion !== null && !(Number.isFinite(inflacion) && inflacion > 0 && inflacion <= 100)) {
    throw new Error('La inflación mensual tiene que estar entre 0 y 100.');
  }
  return { nombre, centavos: d.centavos, fin: d.fin, frecuencia: d.frecuencia, inflacion };
}

function aMeta(f: Record<string, unknown>): Meta {
  return {
    id: String(f.id), nombre: String(f.nombre), centavos: Number(f.centavos), inicio: String(f.inicio),
    fin: String(f.fin), frecuencia: f.frecuencia as Frecuencia, inflacion: f.inflacion === null ? null : Number(f.inflacion),
  };
}

export function listarMetas(db: Database): Meta[] {
  const st = db.prepare('SELECT id, nombre, centavos, inicio, fin, frecuencia, inflacion FROM metas');
  const filas: Meta[] = [];
  while (st.step()) filas.push(aMeta(st.getAsObject()));
  st.free();
  return filas.sort((a, b) => a.fin.localeCompare(b.fin) || a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' }));
}

export function crearMeta(db: Database, datos: DatosMeta, hoy: Date): Meta {
  const d = validar(datos, hoy);
  const meta: Meta = { id: nuevoId('m'), inicio: fechaATexto(hoy), ...d };
  db.run('INSERT INTO metas VALUES (?,?,?,?,?,?,?)',
    [meta.id, meta.nombre, meta.centavos, meta.inicio, meta.fin, meta.frecuencia, meta.inflacion]);
  return meta;
}

export function actualizarMeta(db: Database, id: string, datos: DatosMeta) {
  const actual = listarMetas(db).find((m) => m.id === id);
  if (!actual) throw new Error('La meta no existe.');
  const d = validar(datos, parseFecha(actual.inicio) as Date);
  db.run('UPDATE metas SET nombre=?, centavos=?, fin=?, frecuencia=?, inflacion=? WHERE id=?',
    [d.nombre, d.centavos, d.fin, d.frecuencia, d.inflacion, id]);
}

export function borrarMeta(db: Database, id: string) {
  db.run('DELETE FROM aportes WHERE meta=?', [id]);
  db.run('DELETE FROM metas WHERE id=?', [id]);
}

export function listarAportes(db: Database): Aporte[] {
  const st = db.prepare('SELECT id, meta, fecha, centavos, movimiento FROM aportes');
  const filas: Aporte[] = [];
  while (st.step()) {
    const f = st.getAsObject();
    filas.push({
      id: String(f.id), meta: String(f.meta), fecha: String(f.fecha), centavos: Number(f.centavos),
      movimiento: f.movimiento === null ? null : String(f.movimiento),
    });
  }
  st.free();
  return filas.sort((a, b) => b.fecha.localeCompare(a.fecha) || b.id.localeCompare(a.id));
}

const YA_VINCULADO = 'Ese movimiento ya está registrado como aporte.';

export function registrarAporte(
  db: Database, meta: string, centavos: number, fecha: string, movimiento: string | null = null,
): Aporte {
  if (!listarMetas(db).some((m) => m.id === meta)) throw new Error('La meta no existe.');
  if (!Number.isSafeInteger(centavos) || centavos <= 0) throw new Error('El aporte tiene que ser mayor que cero.');
  if (!parseFecha(fecha)) throw new Error('La fecha del aporte no es válida.');
  if (movimiento !== null && listarAportes(db).some((a) => a.movimiento === movimiento)) throw new Error(YA_VINCULADO);
  const aporte: Aporte = { id: nuevoId('a'), meta, fecha, centavos, movimiento };
  db.run('INSERT INTO aportes (id, meta, fecha, centavos, movimiento) VALUES (?,?,?,?,?)',
    [aporte.id, meta, fecha, centavos, movimiento]);
  return aporte;
}

export function vincularAporte(db: Database, aporte: string, movimiento: string) {
  const todos = listarAportes(db);
  if (todos.some((a) => a.movimiento === movimiento)) throw new Error(YA_VINCULADO);
  if (!todos.some((a) => a.id === aporte && a.movimiento === null)) throw new Error('El aporte no existe o ya está vinculado.');
  db.run('UPDATE aportes SET movimiento=? WHERE id=?', [movimiento, aporte]);
}

export function listarDescartes(db: Database): Set<string> {
  const st = db.prepare('SELECT movimiento FROM descartes');
  const ids = new Set<string>();
  while (st.step()) ids.add(String(st.getAsObject().movimiento));
  st.free();
  return ids;
}

export function descartarMovimiento(db: Database, movimiento: string) {
  db.run('INSERT OR IGNORE INTO descartes VALUES (?)', [movimiento]);
}

export function reconsiderarMovimiento(db: Database, movimiento: string) {
  db.run('DELETE FROM descartes WHERE movimiento=?', [movimiento]);
}

export function borrarAporte(db: Database, id: string) {
  db.run('DELETE FROM aportes WHERE id=?', [id]);
}

export function restaurarMetas(db: Database, metas: unknown, aportes: unknown, descartes: unknown) {
  const existentes = new Set(listarMetas(db).map((m) => m.id));
  for (const m of (Array.isArray(metas) ? metas : []) as any[]) {
    const inicio = typeof m?.inicio === 'string' ? parseFecha(m.inicio) : null;
    if (typeof m?.id !== 'string' || existentes.has(m.id) || !inicio) continue;
    try {
      const d = validar({
        nombre: String(m.nombre ?? ''), centavos: m.centavos, fin: String(m.fin ?? ''),
        frecuencia: m.frecuencia, inflacion: typeof m.inflacion === 'number' ? m.inflacion : null,
      }, inicio);
      db.run('INSERT INTO metas VALUES (?,?,?,?,?,?,?)', [m.id, d.nombre, d.centavos, m.inicio, d.fin, d.frecuencia, d.inflacion]);
      existentes.add(m.id);
    } catch {
      continue;
    }
  }
  const vinculados = new Set(listarAportes(db).flatMap((a) => (a.movimiento ? [a.movimiento] : [])));
  for (const a of (Array.isArray(aportes) ? aportes : []) as any[]) {
    if (typeof a?.id !== 'string' || !existentes.has(a.meta) || typeof a.fecha !== 'string' || !parseFecha(a.fecha)
      || !Number.isSafeInteger(a.centavos) || a.centavos <= 0) continue;
    const libre = typeof a.movimiento === 'string' && !vinculados.has(a.movimiento);
    if (libre) vinculados.add(a.movimiento);
    db.run('INSERT OR IGNORE INTO aportes (id, meta, fecha, centavos, movimiento) VALUES (?,?,?,?,?)',
      [a.id, a.meta, a.fecha, a.centavos, libre ? a.movimiento : null]);
  }
  for (const id of (Array.isArray(descartes) ? descartes : []) as unknown[]) {
    if (typeof id === 'string') descartarMovimiento(db, id);
  }
}
