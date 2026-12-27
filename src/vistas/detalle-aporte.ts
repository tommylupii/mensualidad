import { app } from '../contexto';
import * as bd from '../db';
import * as dm from '../dbmetas';
import { crear } from '../dom';
import { candidatos, centavosDe, sugerenciasDe, type Candidato } from '../aportes';
import { cuenta, type Movimiento } from '../logica';
import { avanceMeta } from '../metas';

export function candidatosAhora(): Candidato[] {
  const yo = bd.leer(app.db, 'usuario');
  return candidatos(bd.listar(app.db), yo, dm.listarMetas(app.db), dm.listarAportes(app.db), dm.listarDescartes(app.db), new Date());
}

export function textoAporte(m: Movimiento): string | null {
  const vinculado = dm.listarAportes(app.db).find((a) => a.movimiento === m.id);
  if (!vinculado) return null;
  return dm.listarMetas(app.db).find((x) => x.id === vinculado.meta)?.nombre ?? 'Una meta';
}

export function puedeSerAporte(m: Movimiento, yo: string): boolean {
  if (!cuenta(m) || m.moneda !== 'ARS' || centavosDe(m) <= 0) return false;
  const hoy = new Date();
  const metas = dm.listarMetas(app.db);
  const aportes = dm.listarAportes(app.db);
  if (metas.length === 0 || aportes.some((a) => a.movimiento === m.id) || dm.listarDescartes(app.db).has(m.id)) return false;
  const sugeridas = new Set(sugerenciasDe(m, yo, metas, aportes, dm.listarDescartes(app.db), hoy).map((s) => s.meta.id));
  return metas.some((meta) => {
    const estado = avanceMeta(meta, aportes, hoy).estado;
    return sugeridas.has(meta.id) || estado === 'al_dia' || estado === 'atrasada';
  });
}

export function seccionAporte(m: Movimiento, cambiar: (accion: () => void) => void): Node[] {
  if (!cuenta(m)) return [];
  const aportes = dm.listarAportes(app.db);
  const vinculado = aportes.find((a) => a.movimiento === m.id);
  if (vinculado) {
    const meta = dm.listarMetas(app.db).find((x) => x.id === vinculado.meta);
    const nota = crear('p', `Registrado como aporte a ${meta?.nombre ?? 'una meta'}.`);
    const quitar = crear('button', 'Quitar de la meta');
    quitar.className = 'enlace';
    quitar.onclick = () => cambiar(() => dm.borrarAporte(app.db, vinculado.id));
    return [crear('h3', 'Meta de ahorro'), nota, quitar];
  }
  if (dm.listarDescartes(app.db).has(m.id)) {
    const nota = crear('p', 'Marcaste este traspaso como no aporte.');
    nota.className = 'suave';
    const otra = crear('button', 'Volver a preguntar');
    otra.className = 'enlace';
    otra.onclick = () => cambiar(() => dm.reconsiderarMovimiento(app.db, m.id));
    return [crear('h3', 'Meta de ahorro'), nota, otra];
  }
  return [];
}
