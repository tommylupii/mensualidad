import type { Database } from 'sql.js';
import { leer, escribir } from './db';
import { cortarPeriodos, desdeActual, reinicioMensual, inicioPeriodo, type EstadoPeriodo, type TramoPeriodo } from './logica';

const ABIERTO = 'periodo_abierto';

const aTexto = (d: Date | null) => (d ? d.toISOString() : '');
const aFecha = (t: string) => (t ? new Date(t) : null);

export function listarPeriodosCrudos(db: Database): { desde: string; hasta: string }[] {
  const st = db.prepare('SELECT desde, hasta FROM periodos ORDER BY hasta DESC, desde DESC');
  const filas: { desde: string; hasta: string }[] = [];
  while (st.step()) {
    const f = st.getAsObject();
    filas.push({ desde: String(f.desde), hasta: String(f.hasta) });
  }
  st.free();
  return filas;
}

export function listarPeriodos(db: Database): TramoPeriodo[] {
  return listarPeriodosCrudos(db).map((f) => ({ desde: aFecha(f.desde), hasta: new Date(f.hasta) }));
}

function guardarTramo(db: Database, desde: string, hasta: string) {
  db.run('DELETE FROM periodos WHERE hasta > ? AND desde < ?', [desde, hasta]);
  db.run('INSERT OR IGNORE INTO periodos (desde, hasta) VALUES (?,?)', [desde, hasta]);
}

function estadoGuardado(db: Database): EstadoPeriodo | null {
  try {
    const e = JSON.parse(leer(db, ABIERTO));
    if (typeof e?.mensual !== 'boolean' || typeof e.desde !== 'string') return null;
    if (e.desde && Number.isNaN(Date.parse(e.desde))) return null;
    return { desde: aFecha(e.desde), mensual: e.mensual };
  } catch {
    return null;
  }
}

export function actualizarPeriodos(db: Database, ahora: Date): boolean {
  const reinicio = leer(db, 'reinicio_mensual');
  const { desde } = desdeActual(leer(db, 'conteo_desde'), reinicio, ahora);
  const actual: EstadoPeriodo = { desde, mensual: reinicioMensual(reinicio) };
  let previo = estadoGuardado(db);
  if (!previo) {
    const primera = String(db.exec('SELECT MIN(fecha) FROM movimientos')[0]?.values[0]?.[0] ?? '');
    if (!primera) return false;
    previo = actual.mensual && primera && !Number.isNaN(Date.parse(primera))
      ? { desde: inicioPeriodo('mes', new Date(primera)), mensual: true }
      : actual;
  }
  for (const t of cortarPeriodos(previo, actual)) guardarTramo(db, aTexto(t.desde), aTexto(t.hasta));
  if (actual.desde && previo.desde && actual.desde.getTime() < previo.desde.getTime()) {
    db.run('DELETE FROM periodos WHERE hasta > ?', [aTexto(actual.desde)]);
  }
  const nuevo = JSON.stringify({ desde: aTexto(actual.desde), mensual: actual.mensual });
  if (leer(db, ABIERTO) === nuevo) return false;
  escribir(db, ABIERTO, nuevo);
  return true;
}

export function restaurarPeriodos(db: Database, crudos: unknown) {
  for (const p of (Array.isArray(crudos) ? crudos : []) as any[]) {
    const desde = typeof p?.desde === 'string' ? p.desde : null;
    if (desde === null || typeof p.hasta !== 'string') continue;
    if (Number.isNaN(Date.parse(p.hasta)) || (desde !== '' && Number.isNaN(Date.parse(desde)))) continue;
    if (desde !== '' && Date.parse(desde) >= Date.parse(p.hasta)) continue;
    db.run('INSERT OR IGNORE INTO periodos (desde, hasta) VALUES (?,?)', [desde, p.hasta]);
  }
}
