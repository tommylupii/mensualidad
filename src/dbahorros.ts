import type { Database } from 'sql.js';
import type { Ahorro, Marca } from './ahorros';
import { FRECUENCIAS, fechaATexto, parseFecha, type Frecuencia } from './metas';

export interface DatosAhorro { nombre: string; centavos: number; frecuencia: Frecuencia }

const nuevoId = (prefijo: string) => `${prefijo}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

function validar(d: DatosAhorro): DatosAhorro {
  const nombre = d.nombre.trim().slice(0, 40);
  if (!nombre) throw new Error('Poné un nombre para el ahorro.');
  if (!Number.isSafeInteger(d.centavos) || d.centavos <= 0) throw new Error('El monto tiene que ser mayor que cero.');
  if (!FRECUENCIAS.includes(d.frecuencia)) throw new Error('Elegí cada cuánto ahorrar.');
  return { nombre, centavos: d.centavos, frecuencia: d.frecuencia };
}

export function listarAhorros(db: Database): Ahorro[] {
  const st = db.prepare('SELECT id, nombre, centavos, frecuencia, inicio FROM ahorros');
  const filas: Ahorro[] = [];
  while (st.step()) {
    const f = st.getAsObject();
    filas.push({
      id: String(f.id), nombre: String(f.nombre), centavos: Number(f.centavos),
      frecuencia: f.frecuencia as Frecuencia, inicio: String(f.inicio),
    });
  }
  st.free();
  return filas.sort((a, b) => a.inicio.localeCompare(b.inicio) || a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' }));
}

export function listarMarcas(db: Database): Marca[] {
  const st = db.prepare('SELECT id, ahorro, fecha, centavos FROM ahorro_marcas');
  const filas: Marca[] = [];
  while (st.step()) {
    const f = st.getAsObject();
    filas.push({ id: String(f.id), ahorro: String(f.ahorro), fecha: String(f.fecha), centavos: Number(f.centavos) });
  }
  st.free();
  return filas.sort((a, b) => b.fecha.localeCompare(a.fecha) || b.id.localeCompare(a.id));
}

export function crearAhorro(db: Database, datos: DatosAhorro, hoy: Date): Ahorro {
  const d = validar(datos);
  const plan: Ahorro = { id: nuevoId('h'), inicio: fechaATexto(hoy), ...d };
  db.run('INSERT INTO ahorros VALUES (?,?,?,?,?)', [plan.id, plan.nombre, plan.centavos, plan.frecuencia, plan.inicio]);
  return plan;
}

export function actualizarAhorro(db: Database, id: string, datos: DatosAhorro) {
  if (!listarAhorros(db).some((a) => a.id === id)) throw new Error('El ahorro no existe.');
  const d = validar(datos);
  db.run('UPDATE ahorros SET nombre=?, centavos=?, frecuencia=? WHERE id=?', [d.nombre, d.centavos, d.frecuencia, id]);
}

export function borrarAhorro(db: Database, id: string) {
  db.run('DELETE FROM ahorro_marcas WHERE ahorro=?', [id]);
  db.run('DELETE FROM ahorros WHERE id=?', [id]);
}

export function marcarAhorro(db: Database, id: string, fecha: string): Marca {
  const plan = listarAhorros(db).find((a) => a.id === id);
  if (!plan) throw new Error('El ahorro no existe.');
  if (!parseFecha(fecha)) throw new Error('La fecha no es válida.');
  const marca: Marca = { id: nuevoId('k'), ahorro: id, fecha, centavos: plan.centavos };
  db.run('INSERT INTO ahorro_marcas VALUES (?,?,?,?)', [marca.id, id, fecha, marca.centavos]);
  return marca;
}

export function deshacerMarca(db: Database, id: string): boolean {
  const ultima = listarMarcas(db).find((m) => m.ahorro === id);
  if (!ultima) return false;
  db.run('DELETE FROM ahorro_marcas WHERE id=?', [ultima.id]);
  return true;
}

export function restaurarAhorros(db: Database, ahorros: unknown, marcas: unknown) {
  const existentes = new Set(listarAhorros(db).map((a) => a.id));
  for (const a of (Array.isArray(ahorros) ? ahorros : []) as any[]) {
    if (typeof a?.id !== 'string' || existentes.has(a.id) || typeof a.inicio !== 'string' || !parseFecha(a.inicio)) continue;
    try {
      const d = validar({ nombre: String(a.nombre ?? ''), centavos: a.centavos, frecuencia: a.frecuencia });
      db.run('INSERT INTO ahorros VALUES (?,?,?,?,?)', [a.id, d.nombre, d.centavos, d.frecuencia, a.inicio]);
      existentes.add(a.id);
    } catch {
      continue;
    }
  }
  for (const m of (Array.isArray(marcas) ? marcas : []) as any[]) {
    if (typeof m?.id !== 'string' || !existentes.has(m.ahorro) || typeof m.fecha !== 'string' || !parseFecha(m.fecha)
      || !Number.isSafeInteger(m.centavos) || m.centavos <= 0) continue;
    db.run('INSERT OR IGNORE INTO ahorro_marcas VALUES (?,?,?,?)', [m.id, m.ahorro, m.fecha, m.centavos]);
  }
}
