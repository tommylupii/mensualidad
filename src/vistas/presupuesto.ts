import { app } from '../contexto';
import * as bd from '../db';
import { $, crear, plataCorta, svg } from '../dom';
import { avancePresupuesto, sumarPeriodo, type Gasto } from '../logica';

const TEXTO_ESTADO = { ok: 'Quedan', cerca: 'Casi en el tope: quedan', pasado: 'Te pasaste' } as const;

export function dibujarPresupuesto(
  idLista: string, idTitulo: string, gastosArs: Gasto[], nombres: Map<string, string>, inicio: Date,
): boolean {
  const topes = bd.listarTopes(app.db);
  const { filas, sinCategoria } = avancePresupuesto(gastosArs, topes, inicio, sumarPeriodo('mes', inicio, 1));
  const lista = $(idLista);
  const hay = filas.length > 0;
  lista.hidden = !hay;
  $(idTitulo).hidden = !hay;
  const items = filas.map((f) => {
    const li = crear('li');
    li.className = `fila-cat tope-${f.estado}`;
    const fila = crear('div');
    fila.append(crear('span', nombres.get(f.categoria) ?? 'Categoría'),
      crear('span', `${plataCorta(f.gastado, 'ARS')} de ${plataCorta(f.tope, 'ARS')}`));
    const barra = svg('svg', { 'aria-hidden': 'true' });
    barra.append(
      svg('rect', { class: 'pista', width: '100%', height: 8, rx: 4 }),
      svg('rect', { class: 'relleno', width: `${Math.min(Math.max(f.porcentaje, 1), 100)}%`, height: 8, rx: 4 }),
    );
    const estado = crear('small', `${TEXTO_ESTADO[f.estado]} ${plataCorta(Math.abs(f.restante), 'ARS')}`);
    estado.className = 'estado-tope';
    li.append(fila, barra, estado);
    return li;
  });
  if (hay && sinCategoria > 0) {
    const li = crear('li');
    li.className = 'fila-cat';
    const fila = crear('div');
    fila.append(crear('span', 'Sin categoría'), crear('span', plataCorta(sinCategoria, 'ARS')));
    const nota = crear('small', 'Categorizalos para que cuenten en su tope');
    nota.className = 'suave';
    li.append(fila, nota);
    items.push(li);
  }
  lista.replaceChildren(...items);
  return hay;
}
