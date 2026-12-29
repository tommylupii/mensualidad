import { conectarMonto, formatearMonto } from '../monto';
import { app, estado, guardando, persistir } from '../contexto';
import * as bd from '../db';
import * as dd from '../dbdeudas';
import { $, crear, fechaYHora, plata } from '../dom';
import { centavosDe } from '../aportes';
import { porPersona, saldo, sugerenciasDeuda, totalesDeuda, type Deuda, type SentidoDeuda } from '../deudas';
import { cuenta, montoACentavos, tituloDe, type Movimiento } from '../logica';
import { fechaATexto } from '../metas';

let persona: string | null = null;

const pesos = (centavos: number) => plata(centavos / 100, 'ARS');
const cuando = (m: Movimiento) => fechaYHora(new Date(m.fecha), { day: 'numeric', month: 'short' });

export function iniciarDeudas() {
  for (const id of ['hoja-deuda', 'hoja-deudas']) {
    const hoja = $<HTMLDialogElement>(id);
    hoja.addEventListener('click', (e) => { if (e.target === hoja) hoja.close(); });
  }
  $('resumen-deudas-ver').onclick = () => abrirDeudas(null);
  $('resumen-devoluciones-ver').onclick = () => abrirDeudas(null);
}

function sugerencias() {
  const yo = bd.leer(app.db, 'usuario');
  return sugerenciasDeuda(bd.listar(app.db), yo, dd.listarDeudas(app.db), dd.listarPagos(app.db), dd.listarDescartesDeuda(app.db));
}

export function dibujarDeudas() {
  const deudas = dd.listarDeudas(app.db);
  const pagos = dd.listarPagos(app.db);
  const t = totalesDeuda(deudas, pagos);
  const hay = t.debo > 0 || t.meDeben > 0;
  $('resumen-deudas').hidden = !hay;
  $('resumen-deudas-texto').textContent = [t.debo > 0 ? `Debés ${pesos(t.debo)}` : '', t.meDeben > 0 ? `Te deben ${pesos(t.meDeben)}` : '']
    .filter(Boolean).join(' · ');
  const posibles = hay ? sugerencias().length : 0;
  $('resumen-devoluciones').hidden = posibles === 0;
  $('resumen-devoluciones-texto').textContent = posibles === 1 ? '1 traspaso parece una devolución' : `${posibles} traspasos parecen devoluciones`;
  const avisos = $('resumen-avisos');
  avisos.hidden = ![...avisos.children].some((c) => !(c as HTMLElement).hidden);
  if ($<HTMLDialogElement>('hoja-deudas').open) pintar();
}

export function textoDeudaDe(m: Movimiento): string | null {
  const deuda = dd.listarDeudas(app.db).find((d) => d.movimiento === m.id);
  if (!deuda) return null;
  const resta = saldo(deuda, dd.listarPagos(app.db));
  if (resta <= 0) return `${deuda.sentido === 'debo' ? 'Devuelta a' : 'Cobrada a'} ${deuda.persona}`;
  return deuda.sentido === 'debo' ? `Le debés ${pesos(resta)} a ${deuda.persona}` : `${deuda.persona} te debe ${pesos(resta)}`;
}

export function seccionDeuda(m: Movimiento): Node[] {
  if (!cuenta(m) || m.moneda !== 'ARS' || centavosDe(m) <= 0) return [];
  const existente = dd.listarDeudas(app.db).find((d) => d.movimiento === m.id);
  const texto = textoDeudaDe(m);
  const boton = crear('button', existente ? 'Editar la deuda' : 'Marcar como deuda');
  boton.className = 'enlace';
  boton.onclick = () => abrirDeudaEditor(m.id);
  const partes: Node[] = [crear('h3', 'Deuda')];
  if (texto) partes.push(crear('p', texto));
  partes.push(boton);
  return partes;
}

export function abrirDeudaEditor(movimiento: string) {
  const hoja = $<HTMLDialogElement>('hoja-deuda');
  const m = bd.listar(app.db).find((x) => x.id === movimiento);
  if (!m) return;
  const total = centavosDe(m);
  const existente = dd.listarDeudas(app.db).find((d) => d.movimiento === movimiento);
  let sentido: SentidoDeuda = existente?.sentido ?? 'debo';

  const form = crear('form') as HTMLFormElement;
  form.noValidate = true;
  const gasto = crear('p', `${tituloDe(m)} · ${pesos(total)}`);
  gasto.className = 'suave';

  const segmentos = crear('div');
  segmentos.className = 'segmentos';
  segmentos.setAttribute('role', 'group');
  segmentos.setAttribute('aria-label', 'Quién debe');
  const botones: [HTMLButtonElement, SentidoDeuda][] = [];
  const marcar = () => botones.forEach(([b, v]) => b.setAttribute('aria-pressed', String(v === sentido)));
  for (const [texto, valor] of [['Yo debo', 'debo'], ['Me deben', 'me_deben']] as [string, SentidoDeuda][]) {
    const b = crear('button', texto) as HTMLButtonElement;
    b.type = 'button';
    b.onclick = () => { sentido = valor; marcar(); };
    botones.push([b, valor]);
    segmentos.append(b);
  }
  marcar();

  const etiquetaPersona = crear('label', 'Persona');
  etiquetaPersona.className = 'etiqueta-campo';
  const nombre = document.createElement('input');
  nombre.type = 'text';
  nombre.maxLength = 40;
  nombre.setAttribute('list', 'personas-deuda');
  nombre.value = existente?.persona ?? '';
  const lista = document.createElement('datalist');
  lista.id = 'personas-deuda';
  for (const p of new Set(dd.listarDeudas(app.db).map((d) => d.persona))) {
    const o = document.createElement('option');
    o.value = p;
    lista.append(o);
  }
  etiquetaPersona.append(nombre, lista);

  const etiquetaMonto = crear('label', 'Monto de la deuda');
  etiquetaMonto.className = 'etiqueta-campo';
  const monto = document.createElement('input');
  monto.type = 'text';
  monto.inputMode = 'decimal';
  conectarMonto(monto);
  monto.value = formatearMonto(String((existente?.centavos ?? total) / 100).replace('.', ','), 0).texto;
  etiquetaMonto.append(monto);

  const mensaje = crear('p');
  mensaje.className = 'error';
  mensaje.setAttribute('role', 'alert');
  const guardar = crear('button', 'Guardar');
  guardar.className = 'boton';
  const cancelar = crear('button', 'Cancelar') as HTMLButtonElement;
  cancelar.type = 'button';
  cancelar.className = 'boton secundario';
  cancelar.onclick = () => hoja.close();
  const partes: Node[] = [crear('h2', 'Deuda'), gasto, segmentos, etiquetaPersona, etiquetaMonto, mensaje, guardar, cancelar];

  if (existente) {
    const borrar = crear('button', 'Borrar deuda') as HTMLButtonElement;
    borrar.type = 'button';
    borrar.className = 'peligro';
    let seguro = false;
    borrar.onclick = async () => {
      if (!seguro) { seguro = true; borrar.textContent = 'Tocá de nuevo para borrar la deuda'; return; }
      dd.borrarDeuda(app.db, existente.id);
      await persistir().catch(() => undefined);
      app.refrescar();
      hoja.close();
      estado('Deuda borrada.');
    };
    partes.push(borrar);
  }

  form.onsubmit = async (ev) => {
    ev.preventDefault();
    mensaje.textContent = '';
    const centavos = monto.value.trim() ? montoACentavos(monto.value) : total;
    if (centavos === null) { mensaje.textContent = 'El monto no es válido.'; return; }
    try {
      if (existente) dd.actualizarDeuda(app.db, existente.id, nombre.value, sentido, centavos);
      else dd.crearDeuda(app.db, movimiento, nombre.value, sentido, centavos);
    } catch (e) {
      mensaje.textContent = e instanceof Error ? e.message : String(e);
      return;
    }
    await persistir().catch(() => undefined);
    app.refrescar();
    hoja.close();
    estado('Deuda guardada.');
  };

  form.append(...partes);
  hoja.replaceChildren(form);
  if (!hoja.open) hoja.showModal();
}

export function abrirDeudas(quien: string | null) {
  persona = quien;
  const hoja = $<HTMLDialogElement>('hoja-deudas');
  pintar();
  if (!hoja.open) hoja.showModal();
}

function boton(texto: string, clase: string, alTocar: () => void) {
  const b = crear('button', texto);
  b.className = clase;
  b.onclick = alTocar;
  return b;
}

function pintar() {
  const hoja = $<HTMLDialogElement>('hoja-deudas');
  const deudas = dd.listarDeudas(app.db);
  const pagos = dd.listarPagos(app.db);
  const movs = new Map(bd.listar(app.db).map((m) => [m.id, m]));
  const hecho = (accion: () => void) => { guardando(accion); app.refrescar(); };

  const cerrar = crear('button', '×');
  cerrar.className = 'revision-cerrar';
  cerrar.setAttribute('aria-label', 'Cerrar');
  cerrar.onclick = () => hoja.close();
  const partes: Node[] = [cerrar];

  const grupos = porPersona(deudas, pagos);
  const grupo = persona === null ? undefined : grupos.find((g) => g.clave === persona);
  if (persona !== null && !grupo) persona = null;

  if (!grupo) {
    partes.push(crear('h2', 'Deudas'));
    const sug = sugerencias();
    if (sug.length) {
      partes.push(crear('h3', 'Posibles devoluciones'));
      for (const s of sug) {
        const origen = movs.get(s.deuda.movimiento);
        const tarjeta = crear('div');
        tarjeta.className = 'tarjeta devolucion';
        const texto = crear('p', `${tituloDe(s.movimiento)} · ${pesos(centavosDe(s.movimiento))} · ${cuando(s.movimiento)} parece saldar «${origen ? tituloDe(origen) : 'un gasto'}» con ${s.deuda.persona}.`);
        tarjeta.append(
          texto,
          boton('Es una devolución', 'boton', () => hecho(() => dd.saldarDeuda(app.db, s.deuda.id, fechaATexto(new Date(s.movimiento.fecha)), s.movimiento.id))),
          boton('No lo es', 'enlace', () => hecho(() => dd.descartarSugerenciaDeuda(app.db, s.deuda.id, s.movimiento.id))),
        );
        partes.push(tarjeta);
      }
    }
    if (grupos.length === 0) {
      const vacio = crear('p', 'No hay deudas pendientes. Marcá un gasto como deuda desde su detalle.');
      vacio.className = 'suave';
      partes.push(vacio);
    } else {
      const ul = crear('ul');
      ul.className = 'grupo';
      for (const g of grupos) {
        const fila = crear('button');
        fila.className = 'fila fila-boton';
        const derecha = crear('span', `${[g.debo > 0 ? `Debés ${pesos(g.debo)}` : '', g.meDeben > 0 ? `Te debe ${pesos(g.meDeben)}` : ''].filter(Boolean).join(' · ')}  ›`);
        derecha.className = 'suave';
        fila.append(crear('span', g.persona), derecha);
        fila.onclick = () => { persona = g.clave; pintar(); };
        const li = crear('li');
        li.append(fila);
        ul.append(li);
      }
      partes.push(ul);
    }
    hoja.replaceChildren(...partes);
    return;
  }

  partes.push(boton('‹ Deudas', 'enlace', () => { persona = null; pintar(); }), crear('h2', grupo.persona));
  for (const d of grupo.deudas) partes.push(tarjetaDeuda(d, movs.get(d.movimiento), pagos.filter((p) => p.deuda === d.id), movs, hecho));
  hoja.replaceChildren(...partes);
}

function tarjetaDeuda(
  d: Deuda, origen: Movimiento | undefined, pagos: ReturnType<typeof dd.listarPagos>,
  movs: Map<string, Movimiento>, hecho: (accion: () => void) => void,
): HTMLElement {
  const resta = saldo(d, pagos);
  const debo = d.sentido === 'debo';
  const tarjeta = crear('div');
  tarjeta.className = 'tarjeta devolucion';
  const titulo = crear('strong', origen ? tituloDe(origen) : 'Gasto');
  const detalle = crear('p', `${debo ? 'Debés' : 'Te debe'} ${pesos(resta)} de ${pesos(d.centavos)}${origen ? ` · ${cuando(origen)}` : ''}`);
  detalle.className = 'suave';
  tarjeta.append(titulo, detalle);

  for (const p of pagos) {
    const fila = crear('p', `${debo ? 'Devolviste' : 'Te devolvió'} ${pesos(p.centavos)} · ${p.fecha}${p.movimiento && movs.has(p.movimiento) ? ' · con un movimiento' : ''}`);
    fila.className = 'suave pago';
    fila.append(' ', boton('Quitar', 'enlace', () => hecho(() => dd.borrarPago(app.db, p.id))));
    tarjeta.append(fila);
  }
  if (resta <= 0) {
    tarjeta.append(crear('p', debo ? 'Devuelta' : 'Cobrada'));
    return tarjeta;
  }

  const hoy = () => fechaATexto(new Date());
  const entera = boton(debo ? 'Devuelta entera' : 'Cobrada entera', 'boton', () => hecho(() => dd.saldarDeuda(app.db, d.id, hoy())));
  const form = crear('form') as HTMLFormElement;
  form.noValidate = true;
  form.hidden = true;
  const campo = document.createElement('input');
  campo.type = 'text';
  campo.inputMode = 'decimal';
  conectarMonto(campo);
  campo.placeholder = 'Monto';
  campo.setAttribute('aria-label', debo ? 'Monto devuelto' : 'Monto cobrado');
  const mensaje = crear('p');
  mensaje.className = 'error';
  mensaje.setAttribute('role', 'alert');
  form.append(campo, mensaje, crear('button', 'Registrar'));
  form.querySelector('button')!.className = 'boton';
  form.onsubmit = (ev) => {
    ev.preventDefault();
    const centavos = montoACentavos(campo.value);
    if (centavos === null) { mensaje.textContent = 'El monto no es válido.'; return; }
    try {
      dd.registrarPago(app.db, d.id, centavos, hoy());
    } catch (e) {
      mensaje.textContent = e instanceof Error ? e.message : String(e);
      return;
    }
    hecho(() => undefined);
  };
  const parcial = boton(debo ? 'Devuelta parcial' : 'Cobrada parcial', 'boton secundario', () => { form.hidden = !form.hidden; if (!form.hidden) campo.focus(); });
  tarjeta.append(entera, parcial, form);
  return tarjeta;
}
