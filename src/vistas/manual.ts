import { conectarMonto, formatearMonto } from '../monto';
import { app, estado, persistir } from '../contexto';
import * as bd from '../db';
import { $, crear } from '../dom';
import { aFechaLocal, deFechaLocal, montoACentavos, tipoDe, type Movimiento } from '../logica';

type TipoManual = 'gasto' | 'ingreso';

export function iniciarManual() {
  const hoja = $<HTMLDialogElement>('hoja-manual');
  hoja.addEventListener('click', (e) => { if (e.target === hoja) hoja.close(); });
  $('nuevo-movimiento').onclick = () => abrirManual(null);
}

export function abrirManual(existente: Movimiento | null) {
  const hoja = $<HTMLDialogElement>('hoja-manual');
  const yo = bd.leer(app.db, 'usuario');
  let tipo: TipoManual = existente ? (tipoDe(existente, yo) === 'ingreso' ? 'ingreso' : 'gasto') : 'gasto';
  let categoria: string | null = null;

  const form = crear('form') as HTMLFormElement;
  form.noValidate = true;

  const segmentos = crear('div');
  segmentos.className = 'segmentos';
  segmentos.setAttribute('role', 'group');
  segmentos.setAttribute('aria-label', 'Tipo de movimiento');
  const fichas = crear('div');
  fichas.className = 'fichas envuelta';
  const botones: [HTMLButtonElement, TipoManual][] = [];
  const pintarTipo = () => {
    botones.forEach(([b, v]) => b.setAttribute('aria-pressed', String(v === tipo)));
    fichas.hidden = tipo !== 'gasto' || existente !== null;
    etiquetaCategoria.hidden = fichas.hidden;
  };
  for (const [texto, valor] of [['Gasto', 'gasto'], ['Ingreso', 'ingreso']] as [string, TipoManual][]) {
    const b = crear('button', texto) as HTMLButtonElement;
    b.type = 'button';
    b.onclick = () => { tipo = valor; pintarTipo(); };
    botones.push([b, valor]);
    segmentos.append(b);
  }

  const campo = (rotulo: string, input: HTMLInputElement) => {
    const l = crear('label', rotulo);
    l.className = 'etiqueta-campo';
    l.append(input);
    return l;
  };
  const monto = document.createElement('input');
  monto.type = 'text';
  monto.inputMode = 'decimal';
  conectarMonto(monto);
  monto.placeholder = '0';
  monto.setAttribute('aria-label', 'Monto en pesos');
  if (existente) monto.value = formatearMonto(String(existente.monto).replace('.', ','), 0).texto;
  const descripcion = document.createElement('input');
  descripcion.type = 'text';
  descripcion.maxLength = 80;
  descripcion.placeholder = 'Ej.: Verdulería';
  descripcion.autocapitalize = 'sentences';
  descripcion.value = existente?.descripcion ?? '';
  const fecha = document.createElement('input');
  fecha.type = 'datetime-local';
  fecha.value = aFechaLocal(existente ? new Date(existente.fecha) : new Date());

  const etiquetaCategoria = crear('h3', 'Categoría (opcional)');
  const ficha = (texto: string, valor: string | null) => {
    const b = crear('button', texto) as HTMLButtonElement;
    b.type = 'button';
    b.className = 'ficha';
    b.onclick = () => {
      categoria = valor;
      fichas.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    };
    b.setAttribute('aria-pressed', String(valor === null));
    return b;
  };
  fichas.append(ficha('Sin categoría', null), ...bd.listarCategorias(app.db).map((c) => ficha(c.nombre, c.id)));

  const mensaje = crear('p');
  mensaje.className = 'error';
  mensaje.setAttribute('role', 'alert');
  const guardar = crear('button', existente ? 'Guardar cambios' : 'Guardar');
  guardar.className = 'boton';
  const cancelar = crear('button', 'Cancelar') as HTMLButtonElement;
  cancelar.type = 'button';
  cancelar.className = 'boton secundario';
  cancelar.onclick = () => hoja.close();

  const partes: Node[] = [crear('h2', existente ? 'Cambiar movimiento' : 'Anotar un movimiento')];
  if (!existente) partes.push(segmentos);
  partes.push(campo('Monto en pesos', monto), campo('Descripción', descripcion), campo('Fecha y hora', fecha));
  if (!existente) partes.push(etiquetaCategoria, fichas);
  partes.push(mensaje, guardar, cancelar);
  pintarTipo();

  form.onsubmit = async (ev) => {
    ev.preventDefault();
    mensaje.textContent = '';
    const centavos = montoACentavos(monto.value);
    if (centavos === null) { mensaje.textContent = 'El monto no es válido.'; return; }
    if (!descripcion.value.trim()) { mensaje.textContent = 'Escribí una descripción.'; return; }
    const iso = deFechaLocal(fecha.value, new Date());
    if (!iso) { mensaje.textContent = 'La fecha no es válida o es futura.'; return; }
    const datos: bd.DatosManual = { tipo, centavos, descripcion: descripcion.value, fecha: iso };
    try {
      if (existente) bd.actualizarManual(app.db, yo, existente.id, datos);
      else bd.crearManual(app.db, yo, datos, categoria);
    } catch (e) {
      mensaje.textContent = e instanceof Error ? e.message : String(e);
      return;
    }
    await persistir().catch(() => undefined);
    app.refrescar();
    hoja.close();
    estado(existente ? 'Movimiento actualizado.' : 'Movimiento anotado.');
  };

  form.append(...partes);
  hoja.replaceChildren(form);
  if (!hoja.open) hoja.showModal();
}

