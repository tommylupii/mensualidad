import type { Database } from 'sql.js';
import { claveDescripcion } from './logica';

export interface Regla { clave: string; descripcion: string; categoria: string | null; nombre: string | null }
export interface CambioRegla { categoria?: string | null; nombre?: string | null }

const LARGO_NOMBRE = 60;
const LARGO_DESCRIPCION = 200;

export function listarReglas(db: Database): Regla[] {
  const st = db.prepare('SELECT clave, descripcion, categoria, nombre FROM reglas');
  const filas: Regla[] = [];
  while (st.step()) {
    const f = st.getAsObject();
    filas.push({
      clave: String(f.clave), descripcion: String(f.descripcion),
      categoria: f.categoria === null ? null : String(f.categoria),
      nombre: f.nombre === null ? null : String(f.nombre),
    });
  }
  st.free();
  return filas.sort((a, b) => a.descripcion.localeCompare(b.descripcion, 'es'));
}

export function obtenerRegla(db: Database, descripcion: string): Regla | null {
  const clave = claveDescripcion(descripcion);
  return listarReglas(db).find((r) => r.clave === clave) ?? null;
}

export function nombresPorClave(db: Database): Map<string, string> {
  const nombres = new Map<string, string>();
  for (const r of listarReglas(db)) if (r.nombre) nombres.set(r.clave, r.nombre);
  return nombres;
}

function categoriaExiste(db: Database, id: string): boolean {
  return db.exec('SELECT 1 FROM categorias WHERE id=?', [id])[0]?.values.length === 1;
}

export function guardarRegla(db: Database, descripcion: string, cambio: CambioRegla): Regla | null {
  const clave = claveDescripcion(descripcion);
  if (!clave) throw new Error('Este movimiento no tiene descripción: no se puede crear una regla.');
  const actual = listarReglas(db).find((r) => r.clave === clave) ?? null;
  let categoria = actual?.categoria ?? null;
  let nombre = actual?.nombre ?? null;
  if (cambio.categoria !== undefined) {
    if (cambio.categoria !== null && !categoriaExiste(db, cambio.categoria)) throw new Error('La categoría no existe.');
    categoria = cambio.categoria;
  }
  if (cambio.nombre !== undefined) {
    const limpio = (cambio.nombre ?? '').trim();
    if (limpio.length > LARGO_NOMBRE) throw new Error(`El nombre puede tener hasta ${LARGO_NOMBRE} letras.`);
    nombre = limpio || null;
  }
  if (categoria === null && nombre === null) {
    db.run('DELETE FROM reglas WHERE clave=?', [clave]);
    return null;
  }
  const muestra = (actual?.descripcion ?? descripcion.trim()).slice(0, LARGO_DESCRIPCION);
  db.run(`INSERT INTO reglas (clave, descripcion, categoria, nombre) VALUES (?,?,?,?)
    ON CONFLICT(clave) DO UPDATE SET categoria=excluded.categoria, nombre=excluded.nombre`,
  [clave, muestra, categoria, nombre]);
  return { clave, descripcion: muestra, categoria, nombre };
}

export function restablecerRegla(db: Database, clave: string, previa: Regla | null) {
  if (previa === null) db.run('DELETE FROM reglas WHERE clave=?', [clave]);
  else {
    db.run(`INSERT INTO reglas (clave, descripcion, categoria, nombre) VALUES (?,?,?,?)
      ON CONFLICT(clave) DO UPDATE SET descripcion=excluded.descripcion, categoria=excluded.categoria, nombre=excluded.nombre`,
    [previa.clave, previa.descripcion, previa.categoria, previa.nombre]);
  }
}

export function borrarRegla(db: Database, clave: string) {
  db.run('DELETE FROM reglas WHERE clave=?', [clave]);
}

export function restaurarReglas(db: Database, reglas: unknown) {
  const conocidas = new Set(listarReglas(db).map((r) => r.clave));
  for (const r of (Array.isArray(reglas) ? reglas : []) as any[]) {
    if (typeof r?.descripcion !== 'string' || typeof r.clave !== 'string') continue;
    const clave = claveDescripcion(r.descripcion);
    if (!clave || clave !== r.clave || conocidas.has(clave)) continue;
    const categoria = typeof r.categoria === 'string' && categoriaExiste(db, r.categoria) ? r.categoria : null;
    const nombre = typeof r.nombre === 'string' && r.nombre.trim() && r.nombre.trim().length <= LARGO_NOMBRE ? r.nombre.trim() : null;
    if (categoria === null && nombre === null) continue;
    db.run('INSERT INTO reglas (clave, descripcion, categoria, nombre) VALUES (?,?,?,?)',
      [clave, r.descripcion.slice(0, LARGO_DESCRIPCION), categoria, nombre]);
    conocidas.add(clave);
  }
}
