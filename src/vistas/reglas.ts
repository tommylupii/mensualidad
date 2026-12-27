import { app, estado, persistir } from '../contexto';
import * as bd from '../db';
import * as rg from '../dbreglas';
import { $, crear } from '../dom';
import { claveDescripcion } from '../logica';

export function iniciarReglas() {
  const hoja = $<HTMLDialogElement>('hoja-regla');
  hoja.addEventListener('click', (e) => { if (e.target === hoja) hoja.close(); });
}

export function dibujarReglas() {
  const nombres = new Map(bd.listarCategorias(app.db).map((c) => [c.id, c.nombre]));
  const reglas = rg.listarReglas(app.db);
  $('reglas-vacio').hidden = reglas.length > 0;
  $('reglas').hidden = reglas.length === 0;
  $('reglas').replaceChildren(...reglas.map((r) => {
    const boton = crear('button');
    boton.className = 'fila fila-boton';
    const izquierda = crear('span', r.nombre ?? r.descripcion);
    if (r.nombre) {
      const original = crear('small', r.descripcion);
      original.className = 'suave';
      izquierda.append(original);
    }
    const derecha = crear('span', `${r.categoria ? nombres.get(r.categoria) ?? 'Sin categoría' : 'Solo nombre'}  ›`);
    derecha.className = 'suave';
    boton.append(izquierda, derecha);
    boton.onclick = () => abrirReglaEditor(r.descripcion);
    const li = crear('li');
    li.append(boton);
    return li;
  }));
}

export function resumenRegla(descripcion: string): string {
  const regla = claveDescripcion(descripcion) ? rg.obtenerRegla(app.db, descripcion) : null;
  if (!regla) return 'Crear una regla para este comercio';
  const nombres = new Map(bd.listarCategorias(app.db).map((c) => [c.id, c.nombre]));
  const partes = [regla.categoria ? `siempre en ${nombres.get(regla.categoria) ?? 'otra categoría'}` : '', regla.nombre ? `se muestra como ${regla.nombre}` : ''];
  return `Regla: ${partes.filter(Boolean).join(' · ')}`;
}

export function abrirReglaEditor(descripcion: string) {
  const hoja = $<HTMLDialogElement>('hoja-regla');
  const existente = rg.obtenerRegla(app.db, descripcion);
  const muestra = existente?.descripcion ?? descripcion.trim();
  let categoria: string | null = existente?.categoria ?? null;

  const form = crear('form') as HTMLFormElement;
  form.noValidate = true;
  const titulo = crear('h2', 'Regla del comercio');
  const original = crear('p', `Descripción: «${muestra}»`);
  original.className = 'suave';

  const etiqueta = crear('label', 'Nombre para mostrar (opcional)');
  etiqueta.className = 'etiqueta-campo';
  const nombre = document.createElement('input');
  nombre.type = 'text';
  nombre.maxLength = 60;
  nombre.placeholder = muestra;
  nombre.value = existente?.nombre ?? '';
  etiqueta.append(nombre);

  const fichas = crear('div');
  fichas.className = 'fichas envuelta';
  const botones: [HTMLButtonElement, string | null][] = [];
  const marcar = () => botones.forEach(([b, valor]) => b.setAttribute('aria-pressed', String(valor === categoria)));
  const agregar = (texto: string, valor: string | null) => {
    const b = crear('button', texto) as HTMLButtonElement;
    b.type = 'button';
    b.className = 'ficha';
    b.onclick = () => { categoria = valor; marcar(); };
    botones.push([b, valor]);
    fichas.append(b);
  };
  agregar('Sin categoría', null);
  for (const c of bd.listarCategorias(app.db)) agregar(c.nombre, c.id);
  marcar();

  const ayuda = crear('p', 'La categoría se aplica a los gastos nuevos y a los que están sin categoría. Lo que elegiste a mano no se toca.');
  ayuda.className = 'suave';
  const mensaje = crear('p');
  mensaje.className = 'error';
  mensaje.setAttribute('role', 'alert');
  const guardar = crear('button', 'Guardar');
  guardar.className = 'boton';
  const cancelar = crear('button', 'Cancelar') as HTMLButtonElement;
  cancelar.type = 'button';
  cancelar.className = 'boton secundario';
  cancelar.onclick = () => hoja.close();
  const partes: Node[] = [titulo, original, etiqueta, crear('h3', 'Categoría'), fichas, ayuda, mensaje, guardar, cancelar];

  if (existente) {
    const borrar = crear('button', 'Borrar regla') as HTMLButtonElement;
    borrar.type = 'button';
    borrar.className = 'peligro';
    let seguro = false;
    borrar.onclick = async () => {
      if (!seguro) { seguro = true; borrar.textContent = 'Tocá de nuevo para borrar la regla'; return; }
      rg.borrarRegla(app.db, existente.clave);
      await persistir().catch(() => undefined);
      app.refrescar();
      hoja.close();
      estado('Regla borrada.');
    };
    partes.push(borrar);
  }

  form.onsubmit = async (ev) => {
    ev.preventDefault();
    mensaje.textContent = '';
    if (categoria === null && !nombre.value.trim()) {
      mensaje.textContent = 'Elegí una categoría o escribí un nombre, o borrá la regla.';
      return;
    }
    let aplicados = 0;
    try {
      rg.guardarRegla(app.db, muestra, { categoria, nombre: nombre.value });
      aplicados = bd.aplicarReglas(app.db, bd.leer(app.db, 'usuario')).length;
    } catch (e) {
      mensaje.textContent = e instanceof Error ? e.message : String(e);
      return;
    }
    await persistir().catch(() => undefined);
    app.refrescar();
    hoja.close();
    estado(`Regla guardada${aplicados ? ` y aplicada a ${aplicados} ${aplicados === 1 ? 'gasto' : 'gastos'}` : ''}.`);
  };

  form.append(...partes);
  hoja.replaceChildren(form);
  if (!hoja.open) hoja.showModal();
}
