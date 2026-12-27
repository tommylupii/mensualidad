import { app } from '../contexto';
import * as bd from '../db';
import * as dm from '../dbmetas';
import { crear, plataAuto } from '../dom';
import { candidatos, centavosDe, sugerenciasDe, type Candidato } from '../aportes';
import { cuenta, type Movimiento } from '../logica';
import { avanceMeta, fechaATexto } from '../metas';

export function candidatosAhora(): Candidato[] {
  const yo = bd.leer(app.db, 'usuario');
  return candidatos(bd.listar(app.db), yo, dm.listarMetas(app.db), dm.listarAportes(app.db), dm.listarDescartes(app.db), new Date());
}

export function textoAporte(m: Movimiento): string | null {
  const vinculado = dm.listarAportes(app.db).find((a) => a.movimiento === m.id);
  if (!vinculado) return null;
  return dm.listarMetas(app.db).find((x) => x.id === vinculado.meta)?.nombre ?? 'Una meta';
}

export function seccionAporte(m: Movimiento, yo: string, cambiar: (accion: () => void) => void): Node[] {
  if (!cuenta(m) || m.moneda !== 'ARS' || centavosDe(m) <= 0) return [];
  const hoy = new Date();
  const metas = dm.listarMetas(app.db);
  const aportes = dm.listarAportes(app.db);
  const descartes = dm.listarDescartes(app.db);
  if (metas.length === 0) return [];

  const vinculado = aportes.find((a) => a.movimiento === m.id);
  if (vinculado) {
    const meta = metas.find((x) => x.id === vinculado.meta);
    const nota = crear('p', `Registrado como aporte a ${meta?.nombre ?? 'una meta'}.`);
    const quitar = crear('button', 'Quitar de la meta');
    quitar.className = 'enlace';
    quitar.onclick = () => cambiar(() => dm.borrarAporte(app.db, vinculado.id));
    return [crear('h3', 'Meta de ahorro'), nota, quitar];
  }

  const sugeridas = new Map(sugerenciasDe(m, yo, metas, aportes, descartes, hoy).map((s) => [s.meta.id, s]));
  const opciones = metas.filter((meta) => {
    const estado = avanceMeta(meta, aportes, hoy).estado;
    return sugeridas.has(meta.id) || estado === 'al_dia' || estado === 'atrasada';
  });
  if (opciones.length === 0) return [];

  const partes: Node[] = [crear('h3', 'Meta de ahorro')];
  const nombres = [...sugeridas.values()].map((s) => s.meta.nombre).join(', ');
  const explicacion = crear('p', sugeridas.size
    ? `Parece un aporte: coincide (con un margen del 5 %) con lo que tocaba ahorrar para ${nombres}. ¿A cuál fue?`
    : 'Si fue un aporte, elegí a qué meta.');
  explicacion.className = sugeridas.size ? '' : 'suave';
  partes.push(explicacion);

  const fichas = crear('div');
  fichas.className = 'fichas envuelta';
  for (const meta of opciones) {
    const sugerencia = sugeridas.get(meta.id);
    const b = crear('button', sugerencia ? `${meta.nombre} · coincide` : meta.nombre);
    b.className = 'ficha';
    b.setAttribute('aria-pressed', 'false');
    b.setAttribute('aria-label', `Es un aporte de ${plataAuto(centavosDe(m) / 100, 'ARS')} a ${meta.nombre}`);
    b.onclick = () => cambiar(() => {
      if (sugerencia?.aporte) dm.vincularAporte(app.db, sugerencia.aporte.id, m.id);
      else dm.registrarAporte(app.db, meta.id, centavosDe(m), fechaATexto(new Date(m.fecha)), m.id);
    });
    fichas.append(b);
  }
  partes.push(fichas);

  if (descartes.has(m.id)) {
    const nota = crear('p', 'Marcaste este traspaso como no aporte.');
    nota.className = 'suave';
    const otra = crear('button', 'Volver a preguntar');
    otra.className = 'enlace';
    otra.onclick = () => cambiar(() => dm.reconsiderarMovimiento(app.db, m.id));
    partes.push(nota, otra);
  } else if (sugeridas.size) {
    const no = crear('button', 'No es un aporte');
    no.className = 'enlace';
    no.onclick = () => cambiar(() => dm.descartarMovimiento(app.db, m.id));
    partes.push(no);
  }
  return partes;
}
