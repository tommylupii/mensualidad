import { app, error, estado, persistir } from '../contexto';
import * as bd from '../db';
import { listarPapelera, restaurarDePapelera } from '../dbpapelera';
import { $, crear, fechaLarga } from '../dom';
import { normalizarTipo, tituloDe, type Movimiento } from '../logica';
import { textoMonto } from './fila';

const DIA = 86_400_000;

export function dibujarPapelera() {
  const yo = bd.leer(app.db, 'usuario');
  const ahora = Date.now();
  const lista = listarPapelera(app.db);
  $('papelera-vacio').hidden = lista.length > 0;
  $('papelera').hidden = lista.length === 0;
  $('papelera').replaceChildren(...lista.map((e) => {
    const m = { ...e.movimiento, tipoUsuario: normalizarTipo(e.movimiento.tipoUsuario) } as unknown as Movimiento;
    const monto = textoMonto(m, yo);
    const dias = Math.max(0, Math.ceil((e.vence.getTime() - ahora) / DIA));
    const detalle = crear('small', `Eliminado el ${fechaLarga(e.borrado, { day: 'numeric', month: 'short' })} · ${dias === 0 ? 'se borra hoy' : dias === 1 ? 'se borra mañana' : `se borra en ${dias} días`}`);
    detalle.className = 'suave';
    const titulo = crear('span', tituloDe(m));
    titulo.append(detalle);
    const importe = crear('span', monto.texto);
    importe.className = `mov-monto ${monto.clase}`.trim();
    const restaurar = crear('button', 'Restaurar');
    restaurar.className = 'enlace';
    restaurar.setAttribute('aria-label', `Restaurar ${tituloDe(m)}`);
    restaurar.onclick = () => {
      if (!restaurarDePapelera(app.db, e.id)) return;
      void persistir().catch(error);
      app.refrescar();
      estado('Movimiento restaurado.');
    };
    const fila = crear('div');
    fila.className = 'fila fila-papelera';
    fila.append(titulo, importe, restaurar);
    const li = crear('li');
    li.append(fila);
    return li;
  }));
}
