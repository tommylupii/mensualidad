import { app, guardando } from '../contexto';
import * as bd from '../db';
import { $, crear } from '../dom';

export function dibujarCategorias() {
  $('cats').replaceChildren(...bd.listarCategorias(app.db).map((c) => {
    const li = crear('li');
    const fila = crear('div');
    const acciones = crear('span');
    const renombrar = crear('button', 'Renombrar');
    renombrar.onclick = () => {
      const nuevo = prompt('Nuevo nombre', c.nombre);
      if (nuevo === null) return;
      guardando(() => bd.renombrarCategoria(app.db, c.id, nuevo));
      app.refrescar();
    };
    const borrar = crear('button', 'Borrar');
    borrar.onclick = () => {
      if (!confirm(`¿Borrar "${c.nombre}"? Sus gastos quedan sin categoría.`)) return;
      guardando(() => bd.borrarCategoria(app.db, c.id));
      app.refrescar();
    };
    acciones.append(renombrar, ' ', borrar);
    fila.append(crear('span', c.nombre), acciones);
    li.append(fila);
    return li;
  }));
}

