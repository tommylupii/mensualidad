import type { Database } from 'sql.js';
import { saldo, SENTIDOS, type Deuda, type PagoDeuda, type SentidoDeuda } from './deudas';
import { parseFecha } from './metas';

const LARGO_PERSONA = 40;
const nuevoId = (prefijo: string) => `${prefijo}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export function listarDeudas(db: Database): Deuda[] {
  const st = db.prepare('SELECT id, movimiento, persona, sentido, centavos FROM deudas');
  const filas: Deuda[] = [];
  while (st.step()) {
    const f = st.getAsObject();
    filas.push({
      id: String(f.id), movimiento: String(f.movimiento), persona: String(f.persona),
      sentido: f.sentido as SentidoDeuda, centavos: Number(f.centavos),
    });
  }
  st.free();
  return filas.sort((a, b) => a.persona.localeCompare(b.persona, 'es') || a.id.localeCompare(b.id));
}

export function listarPagos(db: Database): PagoDeuda[] {
  const st = db.prepare('SELECT id, deuda, fecha, centavos, movimiento FROM pagos_deuda');
  const filas: PagoDeuda[] = [];
  while (st.step()) {
    const f = st.getAsObject();
    filas.push({
      id: String(f.id), deuda: String(f.deuda), fecha: String(f.fecha), centavos: Number(f.centavos),
      movimiento: f.movimiento === null ? null : String(f.movimiento),
    });
  }
  st.free();
  return filas.sort((a, b) => b.fecha.localeCompare(a.fecha) || b.id.localeCompare(a.id));
}

export function listarDescartesDeuda(db: Database): Set<string> {
  const st = db.prepare('SELECT deuda, movimiento FROM descartes_deuda');
  const claves = new Set<string>();
  while (st.step()) {
    const f = st.getAsObject();
    claves.add(`${f.deuda}|${f.movimiento}`);
  }
  st.free();
  return claves;
}

function validarPersona(persona: string): string {
  const limpia = persona.trim().replace(/\s+/g, ' ').slice(0, LARGO_PERSONA);
  if (!limpia) throw new Error('Poné el nombre de la persona.');
  return limpia;
}

function validarMonto(centavos: number) {
  if (!Number.isSafeInteger(centavos) || centavos <= 0) throw new Error('El monto tiene que ser mayor que cero.');
}

function validarSentido(sentido: string) {
  if (!SENTIDOS.includes(sentido as SentidoDeuda)) throw new Error('Elegí si debés o te deben.');
}

function movimiento(db: Database, id: string): { centavos: number; moneda: string } {
  const f = db.exec('SELECT monto, devuelto, moneda FROM movimientos WHERE id=?', [id])[0]?.values[0];
  if (!f) throw new Error('El movimiento no existe.');
  return { centavos: Math.round((Number(f[0]) - Number(f[1])) * 100), moneda: String(f[2]) };
}

export function crearDeuda(db: Database, mov: string, persona: string, sentido: SentidoDeuda, centavos: number): Deuda {
  const nombre = validarPersona(persona);
  validarSentido(sentido);
  validarMonto(centavos);
  const m = movimiento(db, mov);
  if (m.moneda !== 'ARS') throw new Error('Por ahora las deudas son solo en pesos.');
  if (centavos > m.centavos) throw new Error('La deuda no puede ser mayor que el gasto.');
  if (listarDeudas(db).some((d) => d.movimiento === mov)) throw new Error('Este gasto ya tiene una deuda.');
  const deuda: Deuda = { id: nuevoId('d'), movimiento: mov, persona: nombre, sentido, centavos };
  db.run('INSERT INTO deudas (id, movimiento, persona, sentido, centavos) VALUES (?,?,?,?,?)',
    [deuda.id, mov, nombre, sentido, centavos]);
  return deuda;
}

export function actualizarDeuda(db: Database, id: string, persona: string, sentido: SentidoDeuda, centavos: number) {
  const actual = listarDeudas(db).find((d) => d.id === id);
  if (!actual) throw new Error('La deuda no existe.');
  const nombre = validarPersona(persona);
  validarSentido(sentido);
  validarMonto(centavos);
  if (centavos > movimiento(db, actual.movimiento).centavos) throw new Error('La deuda no puede ser mayor que el gasto.');
  const devuelto = listarPagos(db).filter((p) => p.deuda === id).reduce((s, p) => s + p.centavos, 0);
  if (centavos < devuelto) throw new Error('La deuda no puede ser menor que lo que ya se devolvió.');
  db.run('UPDATE deudas SET persona=?, sentido=?, centavos=? WHERE id=?', [nombre, sentido, centavos, id]);
}

export function borrarDeuda(db: Database, id: string) {
  db.run('DELETE FROM pagos_deuda WHERE deuda=?', [id]);
  db.run('DELETE FROM descartes_deuda WHERE deuda=?', [id]);
  db.run('DELETE FROM deudas WHERE id=?', [id]);
}

export function registrarPago(
  db: Database, deuda: string, centavos: number, fecha: string, mov: string | null = null,
): PagoDeuda {
  const d = listarDeudas(db).find((x) => x.id === deuda);
  if (!d) throw new Error('La deuda no existe.');
  const resta = saldo(d, listarPagos(db));
  if (resta <= 0) throw new Error('Esta deuda ya está saldada.');
  validarMonto(centavos);
  if (!parseFecha(fecha)) throw new Error('La fecha no es válida.');
  if (centavos > resta) throw new Error('Eso es más de lo que falta.');
  if (mov !== null && listarPagos(db).some((p) => p.movimiento === mov)) throw new Error('Ese movimiento ya está registrado como pago.');
  const pago: PagoDeuda = { id: nuevoId('p'), deuda, fecha, centavos, movimiento: mov };
  db.run('INSERT INTO pagos_deuda (id, deuda, fecha, centavos, movimiento) VALUES (?,?,?,?,?)', [pago.id, deuda, fecha, centavos, mov]);
  return pago;
}

export function saldarDeuda(db: Database, deuda: string, fecha: string, mov: string | null = null): PagoDeuda {
  const d = listarDeudas(db).find((x) => x.id === deuda);
  if (!d) throw new Error('La deuda no existe.');
  const resta = saldo(d, listarPagos(db));
  if (resta <= 0) throw new Error('Esta deuda ya está saldada.');
  return registrarPago(db, deuda, resta, fecha, mov);
}

export function borrarPago(db: Database, id: string) {
  db.run('DELETE FROM pagos_deuda WHERE id=?', [id]);
}

export function descartarSugerenciaDeuda(db: Database, deuda: string, mov: string) {
  db.run('INSERT OR IGNORE INTO descartes_deuda VALUES (?,?)', [deuda, mov]);
}

export function restaurarDeudas(db: Database, deudas: unknown, pagos: unknown, descartes: unknown) {
  const existentes = new Set(listarDeudas(db).map((d) => d.id));
  const origenes = new Set(listarDeudas(db).map((d) => d.movimiento));
  for (const d of (Array.isArray(deudas) ? deudas : []) as any[]) {
    if (typeof d?.id !== 'string' || existentes.has(d.id) || typeof d.movimiento !== 'string' || origenes.has(d.movimiento)) continue;
    try {
      const deuda = crearDeuda(db, d.movimiento, String(d.persona ?? ''), d.sentido, d.centavos);
      db.run('UPDATE deudas SET id=? WHERE id=?', [d.id, deuda.id]);
      existentes.add(d.id);
      origenes.add(d.movimiento);
    } catch {
      continue;
    }
  }
  const usados = new Set(listarPagos(db).flatMap((p) => (p.movimiento ? [p.movimiento] : [])));
  for (const p of (Array.isArray(pagos) ? pagos : []) as any[]) {
    if (typeof p?.id !== 'string' || !existentes.has(p.deuda) || typeof p.fecha !== 'string' || !parseFecha(p.fecha)
      || !Number.isSafeInteger(p.centavos) || p.centavos <= 0) continue;
    const libre = typeof p.movimiento === 'string' && !usados.has(p.movimiento);
    if (libre) usados.add(p.movimiento);
    db.run('INSERT OR IGNORE INTO pagos_deuda (id, deuda, fecha, centavos, movimiento) VALUES (?,?,?,?,?)',
      [p.id, p.deuda, p.fecha, p.centavos, libre ? p.movimiento : null]);
  }
  for (const c of (Array.isArray(descartes) ? descartes : []) as unknown[]) {
    if (typeof c !== 'string') continue;
    const [deuda, mov] = c.split('|');
    if (deuda && mov && existentes.has(deuda)) descartarSugerenciaDeuda(db, deuda, mov);
  }
}
