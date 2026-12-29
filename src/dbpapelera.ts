import type { Database } from 'sql.js';

export const DIAS_PAPELERA = 30;

type Fila = Record<string, string | number | null>;

interface Instantanea {
  movimiento: Fila;
  aportes: string[];
  pagos: string[];
  descartada: boolean;
  descartesDeuda: string[];
  deuda: { fila: Fila; pagos: Fila[]; descartes: string[] } | null;
}

export interface EntradaPapelera { id: string; borrado: string; datos: string }

function filas(db: Database, sql: string, params: (string | number | null)[] = []): Fila[] {
  const st = db.prepare(sql);
  st.bind(params);
  const out: Fila[] = [];
  while (st.step()) out.push(st.getAsObject() as Fila);
  st.free();
  return out;
}

const textos = (lista: Fila[], campo: string) => lista.map((f) => String(f[campo]));

function columnas(db: Database, tabla: string): string[] {
  return textos(filas(db, `PRAGMA table_info(${tabla})`), 'name');
}

function insertar(db: Database, tabla: string, fila: Fila) {
  const validas = columnas(db, tabla);
  const claves = Object.keys(fila).filter((c) => validas.includes(c));
  db.run(`INSERT OR IGNORE INTO ${tabla} (${claves.join(',')}) VALUES (${claves.map(() => '?').join(',')})`,
    claves.map((c) => fila[c] ?? null));
}

export function guardarEnPapelera(db: Database, id: string, ahora: Date) {
  const [movimiento] = filas(db, 'SELECT * FROM movimientos WHERE id=?', [id]);
  if (!movimiento) return;
  const [deuda] = filas(db, 'SELECT * FROM deudas WHERE movimiento=?', [id]);
  const datos: Instantanea = {
    movimiento,
    aportes: textos(filas(db, 'SELECT id FROM aportes WHERE movimiento=?', [id]), 'id'),
    pagos: textos(filas(db, 'SELECT id FROM pagos_deuda WHERE movimiento=?', [id]), 'id'),
    descartada: filas(db, 'SELECT 1 AS x FROM descartes WHERE movimiento=?', [id]).length > 0,
    descartesDeuda: textos(filas(db, 'SELECT deuda FROM descartes_deuda WHERE movimiento=?', [id]), 'deuda'),
    deuda: deuda ? {
      fila: deuda,
      pagos: filas(db, 'SELECT * FROM pagos_deuda WHERE deuda=?', [String(deuda.id)]),
      descartes: textos(filas(db, 'SELECT movimiento FROM descartes_deuda WHERE deuda=?', [String(deuda.id)]), 'movimiento'),
    } : null,
  };
  db.run('INSERT OR REPLACE INTO papelera VALUES (?,?,?)', [id, ahora.toISOString(), JSON.stringify(datos)]);
}

function leer(datos: string): Instantanea | null {
  try {
    const d = JSON.parse(datos);
    return d && typeof d.movimiento?.id === 'string' ? d as Instantanea : null;
  } catch {
    return null;
  }
}

export function listarPapeleraCruda(db: Database): EntradaPapelera[] {
  return filas(db, 'SELECT id, borrado, datos FROM papelera ORDER BY borrado DESC, id')
    .map((f) => ({ id: String(f.id), borrado: String(f.borrado), datos: String(f.datos) }));
}

export interface Borrado { id: string; borrado: Date; vence: Date; movimiento: Record<string, string | number | null> }

export function listarPapelera(db: Database): Borrado[] {
  const lista: Borrado[] = [];
  for (const e of listarPapeleraCruda(db)) {
    const datos = leer(e.datos);
    const borrado = new Date(e.borrado);
    if (!datos || Number.isNaN(borrado.getTime())) continue;
    lista.push({
      id: e.id, borrado, vence: new Date(borrado.getTime() + DIAS_PAPELERA * 86_400_000), movimiento: datos.movimiento,
    });
  }
  return lista;
}

export function restaurarDePapelera(db: Database, id: string): boolean {
  const entrada = listarPapeleraCruda(db).find((e) => e.id === id);
  const datos = entrada ? leer(entrada.datos) : null;
  if (!datos) return false;
  db.run('BEGIN');
  try {
    insertar(db, 'movimientos', datos.movimiento);
    db.run('DELETE FROM eliminados WHERE id=?', [id]);
    for (const a of datos.aportes ?? []) db.run('UPDATE aportes SET movimiento=? WHERE id=? AND movimiento IS NULL', [id, a]);
    for (const p of datos.pagos ?? []) db.run('UPDATE pagos_deuda SET movimiento=? WHERE id=? AND movimiento IS NULL', [id, p]);
    if (datos.descartada) db.run('INSERT OR IGNORE INTO descartes VALUES (?)', [id]);
    for (const d of datos.descartesDeuda ?? []) {
      if (filas(db, 'SELECT 1 AS x FROM deudas WHERE id=?', [d]).length) db.run('INSERT OR IGNORE INTO descartes_deuda VALUES (?,?)', [d, id]);
    }
    if (datos.deuda && !filas(db, 'SELECT 1 AS x FROM deudas WHERE id=? OR movimiento=?', [String(datos.deuda.fila.id), id]).length) {
      insertar(db, 'deudas', datos.deuda.fila);
      const vinculados = new Set(textos(filas(db, 'SELECT movimiento FROM pagos_deuda WHERE movimiento IS NOT NULL'), 'movimiento'));
      for (const pago of datos.deuda.pagos ?? []) {
        const movimiento = typeof pago.movimiento === 'string' && !vinculados.has(pago.movimiento) ? pago.movimiento : null;
        if (movimiento) vinculados.add(movimiento);
        insertar(db, 'pagos_deuda', { ...pago, movimiento });
      }
      for (const m of datos.deuda.descartes ?? []) db.run('INSERT OR IGNORE INTO descartes_deuda VALUES (?,?)', [String(datos.deuda.fila.id), m]);
    }
    db.run('DELETE FROM papelera WHERE id=?', [id]);
    db.run('COMMIT');
  } catch (e) {
    db.run('ROLLBACK');
    throw e;
  }
  return true;
}

export function vaciarPapeleraVieja(db: Database, ahora: Date): boolean {
  const limite = new Date(ahora.getTime() - DIAS_PAPELERA * 86_400_000).toISOString();
  const antes = filas(db, 'SELECT COUNT(*) AS n FROM papelera')[0].n;
  db.run('DELETE FROM papelera WHERE borrado < ?', [limite]);
  return filas(db, 'SELECT COUNT(*) AS n FROM papelera')[0].n !== antes;
}

export function restaurarPapelera(db: Database, entradas: unknown) {
  for (const e of (Array.isArray(entradas) ? entradas : []) as any[]) {
    if (typeof e?.id !== 'string' || typeof e.borrado !== 'string' || typeof e.datos !== 'string') continue;
    if (Number.isNaN(Date.parse(e.borrado)) || leer(e.datos)?.movimiento.id !== e.id) continue;
    db.run('INSERT OR IGNORE INTO papelera VALUES (?,?,?)', [e.id, e.borrado, e.datos]);
  }
}

export function eliminadosAnteriores(db: Database): string[] {
  return textos(filas(db, 'SELECT id FROM eliminados WHERE id NOT IN (SELECT id FROM papelera) ORDER BY id'), 'id');
}

export function liberarEliminadosAnteriores(db: Database): number {
  const ids = eliminadosAnteriores(db);
  for (const id of ids) db.run('DELETE FROM eliminados WHERE id=?', [id]);
  return ids.length;
}
