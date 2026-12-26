import type { Database } from 'sql.js';
import type { Movimiento, Tipo } from './logica';

const COLUMNAS = ['id', 'fuente', 'fecha', 'monto', 'devuelto', 'moneda', 'estado',
  'operacion', 'medio', 'pagador', 'cobrador', 'descripcion', 'tipoUsuario'] as const;

export function crearTablas(db: Database) {
  db.run(`CREATE TABLE IF NOT EXISTS movimientos (
    id TEXT PRIMARY KEY, fuente TEXT, fecha TEXT, monto REAL, devuelto REAL, moneda TEXT,
    estado TEXT, operacion TEXT, medio TEXT, pagador TEXT, cobrador TEXT, descripcion TEXT,
    tipoUsuario TEXT);
    CREATE TABLE IF NOT EXISTS config (clave TEXT PRIMARY KEY, valor TEXT);`);
}

export function guardar(db: Database, movs: Movimiento[]) {
  const cambios = COLUMNAS.filter((c) => c !== 'id' && c !== 'tipoUsuario')
    .map((c) => `${c}=excluded.${c}`).join(', ');
  const st = db.prepare(`INSERT INTO movimientos (${COLUMNAS.join(',')})
    VALUES (${COLUMNAS.map(() => '?').join(',')})
    ON CONFLICT(id) DO UPDATE SET ${cambios},
      tipoUsuario=COALESCE(excluded.tipoUsuario, movimientos.tipoUsuario)`);
  db.run('BEGIN');
  try {
    for (const m of movs) st.run(COLUMNAS.map((c) => m[c]));
    db.run('COMMIT');
  } catch (e) {
    db.run('ROLLBACK');
    throw e;
  } finally {
    st.free();
  }
}

export function listar(db: Database): Movimiento[] {
  const st = db.prepare('SELECT * FROM movimientos');
  const filas: Movimiento[] = [];
  while (st.step()) filas.push(st.getAsObject() as unknown as Movimiento);
  st.free();
  return filas.sort((a, b) => Date.parse(b.fecha) - Date.parse(a.fecha));
}

export function clasificar(db: Database, id: string, tipo: Tipo) {
  db.run('UPDATE movimientos SET tipoUsuario=? WHERE id=?', [tipo, id]);
}

export function leer(db: Database, clave: string): string {
  return String(db.exec('SELECT valor FROM config WHERE clave=?', [clave])[0]?.values[0]?.[0] ?? '');
}

export function escribir(db: Database, clave: string, valor: string) {
  db.run('INSERT INTO config VALUES (?,?) ON CONFLICT(clave) DO UPDATE SET valor=excluded.valor', [clave, valor]);
}

export function exportar(db: Database): string {
  return JSON.stringify({ app: 'mensualidad', version: 1, movimientos: listar(db) });
}

export function importar(db: Database, texto: string): number {
  const copia = JSON.parse(texto);
  if (copia?.app !== 'mensualidad' || !Array.isArray(copia.movimientos)) {
    throw new Error('El archivo no es una copia de Mensualidad.');
  }
  const valido = (m: any) => typeof m?.id === 'string' && typeof m.monto === 'number' &&
    COLUMNAS.every((c) => c in m);
  if (!copia.movimientos.every(valido)) throw new Error('La copia está dañada.');
  guardar(db, copia.movimientos);
  return copia.movimientos.length;
}
