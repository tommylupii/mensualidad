import { conectarMonto, formatearMonto } from '../monto';
import { app, error, guardando, persistir } from '../contexto';
import * as bd from '../db';
import { $, crear, plataCorta } from '../dom';
import { montoACentavos, reinicioMensual } from '../logica';

export function iniciarAjustes() {
  const reinicio = $<HTMLInputElement>('reinicio-mensual');
  reinicio.onchange = async () => {
    bd.escribir(app.db, 'reinicio_mensual', reinicio.checked ? '1' : '0');
    await persistir().catch(() => undefined);
    app.refrescar();
  };
  const cargas = $<HTMLInputElement>('cargas-ingreso');
  cargas.onchange = async () => {
    bd.escribir(app.db, 'cargas_ingreso', cargas.checked ? '1' : '0');
    await persistir().catch(() => undefined);
    app.refrescar();
  };
  const preguntarTopes = $<HTMLInputElement>('preguntar-topes');
  preguntarTopes.onchange = async () => {
    bd.escribir(app.db, 'preguntar_topes', preguntarTopes.checked ? '1' : '0');
    await persistir().catch(() => undefined);
  };
  $('nueva-categoria').onclick = (e) => { e.preventDefault(); e.stopPropagation(); abrirEditor(null); };
  const hoja = $<HTMLDialogElement>('hoja-categoria');
  hoja.addEventListener('click', (e) => { if (e.target === hoja) hoja.close(); });
}

export function dibujarCategorias() {
  $<HTMLInputElement>('reinicio-mensual').checked = reinicioMensual(bd.leer(app.db, 'reinicio_mensual'));
  $<HTMLInputElement>('preguntar-topes').checked = bd.leer(app.db, 'preguntar_topes') !== '0';
  $<HTMLInputElement>('cargas-ingreso').checked = bd.leer(app.db, 'cargas_ingreso') !== '0';
  const usos = new Map<string, number>();
  for (const m of bd.listar(app.db)) if (m.categoria) usos.set(m.categoria, (usos.get(m.categoria) ?? 0) + 1);
  const topes = bd.listarTopes(app.db);
  $('cats').replaceChildren(...bd.listarCategorias(app.db).map((c) => {
    const boton = crear('button');
    boton.className = 'fila fila-boton';
    const cantidad = usos.get(c.id) ?? 0;
    const derecha = crear('span', cantidad === 0 ? '›' : `${cantidad} ${cantidad === 1 ? 'gasto' : 'gastos'}  ›`);
    derecha.className = 'suave';
    const izquierda = crear('span', c.nombre);
    const tope = topes.get(c.id);
    if (tope !== undefined) {
      const detalle = crear('small', `Tope mensual ${plataCorta(tope / 100, 'ARS')}`);
      detalle.className = 'suave';
      izquierda.append(detalle);
    }
    boton.append(izquierda, derecha);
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
  const topeActual = categoria ? bd.listarTopes(app.db).get(categoria.id) : undefined;
  const etiquetaTope = crear('label', 'Tope mensual en pesos (opcional)');
  etiquetaTope.className = 'etiqueta-campo';
  const campoTope = document.createElement('input');
  campoTope.type = 'text';
  campoTope.inputMode = 'decimal';
  conectarMonto(campoTope);
  campoTope.placeholder = 'Sin tope';
  campoTope.value = topeActual === undefined ? '' : formatearMonto(String(topeActual / 100).replace('.', ','), 0).texto;
  etiquetaTope.append(campoTope);
  const mensaje = crear('p');
  mensaje.className = 'error';
  mensaje.setAttribute('role', 'alert');

  const guardar = crear('button', 'Guardar');
  guardar.className = 'boton';
  const cancelar = crear('button', 'Cancelar') as HTMLButtonElement;
  cancelar.type = 'button';
  cancelar.className = 'boton secundario';
  cancelar.onclick = () => hoja.close();

  form.append(campo, etiquetaTope, mensaje, guardar, cancelar);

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
    const textoTope = campoTope.value.trim();
    const tope = textoTope ? montoACentavos(textoTope) : null;
    if (textoTope && tope === null) {
      mensaje.textContent = 'El tope tiene que ser un monto mayor que cero, por ejemplo 50000.';
      return;
    }
    try {
      const id = categoria ? categoria.id : bd.crearCategoria(app.db, campo.value).id;
      if (categoria) bd.renombrarCategoria(app.db, id, campo.value);
      bd.fijarTope(app.db, id, tope);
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
