import { app, error, guardando, persistir } from '../contexto';
import * as bd from '../db';
import { $, crear } from '../dom';

export function iniciarAjustes() {
  $('nueva-categoria').onclick = () => abrirEditor(null);
  const hoja = $<HTMLDialogElement>('hoja-categoria');
  hoja.addEventListener('click', (e) => { if (e.target === hoja) hoja.close(); });
}

export function dibujarCategorias() {
  const usos = new Map<string, number>();
  for (const m of bd.listar(app.db)) if (m.categoria) usos.set(m.categoria, (usos.get(m.categoria) ?? 0) + 1);
  $('cats').replaceChildren(...bd.listarCategorias(app.db).map((c) => {
    const boton = crear('button');
    boton.className = 'fila fila-boton';
    const cantidad = usos.get(c.id) ?? 0;
    const derecha = crear('span', `${cantidad} ${cantidad === 1 ? 'gasto' : 'gastos'}  ›`);
    derecha.className = 'suave';
    boton.append(crear('span', c.nombre), derecha);
    boton.onclick = () => abrirEditor(c);
    const li = crear('li');
    li.append(boton);
    return li;
  }));
}

function abrirEditor(categoria: bd.Categoria | null) {
  const hoja = $<HTMLDialogElement>('hoja-categoria');
  const form = crear('form');
  const campo = document.createElement('input');
  campo.type = 'text';
  campo.maxLength = 40;
  campo.placeholder = 'Nombre de la categoría';
  campo.value = categoria?.nombre ?? '';
  campo.setAttribute('aria-label', 'Nombre de la categoría');
  campo.autocapitalize = 'sentences';
  const mensaje = crear('p');
  mensaje.className = 'error';
  mensaje.setAttribute('role', 'alert');

  const guardar = crear('button', 'Guardar');
  guardar.className = 'boton';
  const cancelar = crear('button', 'Cancelar') as HTMLButtonElement;
  cancelar.type = 'button';
  cancelar.className = 'boton secundario';
  cancelar.onclick = () => hoja.close();

  form.append(campo, mensaje, guardar, cancelar);

  if (categoria) {
    const cantidad = bd.listar(app.db).filter((m) => m.categoria === categoria.id).length;
    const borrar = crear('button', 'Borrar categoría') as HTMLButtonElement;
    borrar.type = 'button';
    borrar.className = 'peligro';
    let seguro = false;
    borrar.onclick = () => {
      if (!seguro) {
        seguro = true;
        borrar.textContent = cantidad
          ? `Tocá de nuevo para borrar: ${cantidad} ${cantidad === 1 ? 'gasto queda' : 'gastos quedan'} sin categoría`
          : 'Tocá de nuevo para borrar';
        return;
      }
      guardando(() => bd.borrarCategoria(app.db, categoria.id));
      app.refrescar();
      hoja.close();
    };
    form.append(borrar);
  }

  form.onsubmit = (ev) => {
    ev.preventDefault();
    try {
      if (categoria) bd.renombrarCategoria(app.db, categoria.id, campo.value);
      else bd.crearCategoria(app.db, campo.value);
    } catch (e) {
      mensaje.textContent = e instanceof Error ? e.message : String(e);
      return;
    }
    void persistir().catch(error);
    app.refrescar();
    hoja.close();
  };

  hoja.replaceChildren(crear('h2', categoria ? 'Editar categoría' : 'Nueva categoría'), form);
  hoja.showModal();
  campo.focus();
}
