import { app, error, estado as avisar, persistir } from '../contexto';
import * as dm from '../dbmetas';
import { $, crear, fechaLarga, plataAuto, svg } from '../dom';
import { montoACentavos } from '../logica';
import {
  FRECUENCIAS, avanceMeta, diasEntre, fechaATexto, leerPorcentaje, parseFecha,
  type EstadoMeta, type Frecuencia, type Meta,
} from '../metas';

const ROTULO_ESTADO: Record<EstadoMeta, string> = { cumplida: 'Cumplida', al_dia: 'Al día', atrasada: 'Atrasada', vencida: 'Vencida' };
const POR: Record<Frecuencia, string> = { dia: 'por día', semana: 'por semana', mes: 'por mes' };
const ROTULO_FRECUENCIA: Record<Frecuencia, string> = { dia: 'Día', semana: 'Semana', mes: 'Mes' };

const pesos = (centavos: number) => plataAuto(centavos / 100, 'ARS');
const fechaCorta = (texto: string) => {
  const d = parseFecha(texto);
  return d ? fechaLarga(d, { day: 'numeric', month: 'short', year: 'numeric' }) : texto;
};
const mensajeDe = (e: unknown) => (e instanceof Error ? e.message : String(e));

function guardado() {
  void persistir().catch(error);
  app.refrescar();
}

export function iniciarMetas() {
  $('nueva-meta').onclick = () => abrirEditor(null);
  for (const id of ['hoja-meta', 'hoja-aporte']) {
    const hoja = $<HTMLDialogElement>(id);
    hoja.addEventListener('click', (e) => { if (e.target === hoja) hoja.close(); });
  }
}

export function dibujarMetas() {
  const hoy = new Date();
  const metas = dm.listarMetas(app.db);
  const aportes = dm.listarAportes(app.db);
  $('metas-vacio').hidden = metas.length > 0;
  $('metas').replaceChildren(...metas.map((m) => tarjeta(m, avanceMeta(m, aportes, hoy), hoy)));
}

function tarjeta(m: Meta, a: ReturnType<typeof avanceMeta>, hoy: Date) {
  const li = crear('li');
  li.className = `tarjeta meta meta-${a.estado}`;

  const cabecera = crear('button');
  cabecera.className = 'meta-cabecera';
  cabecera.setAttribute('aria-label', `Editar la meta ${m.nombre}`);
  const estado = crear('span', ROTULO_ESTADO[a.estado]);
  estado.className = 'meta-estado';
  cabecera.append(crear('strong', m.nombre), estado);
  cabecera.onclick = () => abrirEditor(m);

  const montos = crear('p', `${pesos(a.aportado)} de ${pesos(a.objetivo)}`);
  montos.className = 'meta-montos';
  const barra = svg('svg', { 'aria-hidden': 'true' });
  barra.append(
    svg('rect', { class: 'pista', width: '100%', height: 8, rx: 4 }),
    svg('rect', { class: 'relleno', width: `${Math.min(Math.max(a.porcentaje, 1), 100)}%`, height: 8, rx: 4 }),
  );

  const fin = parseFecha(m.fin);
  const dias = fin ? diasEntre(hoy, fin) : 0;
  const plazo = crear('p');
  plazo.className = 'meta-nota';
  plazo.textContent = a.estado === 'cumplida' ? '¡Meta cumplida!'
    : a.estado === 'vencida' ? `Venció el ${fechaCorta(m.fin)} y faltan ${pesos(a.falta)}. Editala para darle más plazo.`
    : `Fecha límite ${fechaCorta(m.fin)} · ${dias === 0 ? 'vence hoy' : dias === 1 ? 'falta 1 día' : `faltan ${dias} días`}`;

  const partes: Node[] = [cabecera, montos, barra, plazo];
  const pie = crear('div');
  pie.className = 'meta-pie';
  if (a.cuotas && a.cuota !== null) {
    const cuota = crear('div');
    cuota.className = 'meta-cuota';
    cuota.append(crear('strong', `Ahorrá ${pesos(a.cuota)} ${POR[m.frecuencia]}`));
    const otras = FRECUENCIAS.filter((f) => f !== m.frecuencia).map((f) => `${pesos(a.cuotas![f])} ${POR[f]}`).join(' · ');
    const detalle = crear('small', otras);
    detalle.className = 'suave';
    cuota.append(detalle);
    pie.append(cuota);
  }
  if (a.estado === 'al_dia' || a.estado === 'atrasada') {
    const debido = a.cuota as number;
    const aporte = crear('button', `Aporté ${pesos(debido)}`);
    aporte.className = 'boton';
    aporte.setAttribute('aria-label', `Aporté ${pesos(debido)} a ${m.nombre}`);
    aporte.onclick = () => {
      dm.registrarAporte(app.db, m.id, debido, fechaATexto(new Date()));
      guardado();
      avisar(`Aporte de ${pesos(debido)} registrado en ${m.nombre}.`);
    };
    pie.append(aporte);
  }
  if (pie.childNodes.length) partes.push(pie);
  if (m.inflacion) {
    const nota = crear('small', `Ajustada por una inflación de ${String(m.inflacion).replace('.', ',')}% mensual`);
    nota.className = 'suave';
    partes.push(nota);
  }
  const acciones = crear('div');
  acciones.className = 'meta-acciones';
  const historial = crear('button', 'Ver aportes');
  historial.onclick = () => abrirAportes(m.id);
  const editar = crear('button', 'Editar');
  editar.onclick = () => abrirEditor(m);
  const borrar = crear('button', 'Borrar');
  borrar.className = 'peligro';
  let seguro = false;
  borrar.onclick = () => {
    if (!seguro) {
      seguro = true;
      const aportes = dm.listarAportes(app.db).filter((x) => x.meta === m.id).length;
      borrar.textContent = aportes ? `Tocá de nuevo para borrar (se pierden ${aportes} ${aportes === 1 ? 'aporte' : 'aportes'})` : 'Tocá de nuevo para borrar';
      setTimeout(() => { seguro = false; borrar.textContent = 'Borrar'; }, 4000);
      return;
    }
    dm.borrarMeta(app.db, m.id);
    guardado();
    avisar(`Meta ${m.nombre} borrada.`);
  };
  for (const b of [historial, editar, borrar]) b.classList.add('enlace');
  acciones.append(historial, editar, borrar);
  partes.push(acciones);
  li.append(...partes);
  return li;
}

function campo(etiqueta: string, tipo: string, valor: string, ajustes: Partial<HTMLInputElement> = {}) {
  const rotulo = crear('label', etiqueta);
  rotulo.className = 'etiqueta-campo';
  const input = document.createElement('input');
  input.type = tipo;
  input.value = valor;
  Object.assign(input, ajustes);
  rotulo.append(input);
  return { rotulo, input };
}

function abrirEditor(meta: Meta | null) {
  const hoja = $<HTMLDialogElement>('hoja-meta');
  const hoy = new Date();
  const manana = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() + 1);
  const aportesDeLaMeta = meta ? dm.listarAportes(app.db).filter((a) => a.meta === meta.id) : [];
  let frecuencia: Frecuencia = meta?.frecuencia ?? 'mes';

  const form = crear('form') as HTMLFormElement;
  form.noValidate = true;
  const nombre = campo('Nombre', 'text', meta?.nombre ?? '', { maxLength: 40, placeholder: 'Por ejemplo, Viaje' });
  nombre.input.autocapitalize = 'sentences';
  const monto = campo('Monto a ahorrar, en pesos', 'text', meta ? String(meta.centavos / 100).replace('.', ',') : '', { placeholder: '100000' });
  monto.input.inputMode = 'decimal';
  const fecha = campo('Fecha límite', 'date', meta?.fin ?? '', { min: fechaATexto(manana) });
  const inflacion = campo('Inflación mensual estimada, % (opcional)', 'text', meta?.inflacion ? String(meta.inflacion).replace('.', ',') : '', { placeholder: 'Sin ajuste' });
  inflacion.input.inputMode = 'decimal';

  const segmentos = crear('div');
  segmentos.className = 'segmentos';
  segmentos.setAttribute('role', 'group');
  segmentos.setAttribute('aria-label', 'Cada cuánto ahorrar');
  const botones = FRECUENCIAS.map((f) => {
    const b = crear('button', ROTULO_FRECUENCIA[f]) as HTMLButtonElement;
    b.type = 'button';
    b.onclick = () => { frecuencia = f; marcar(); actualizar(); };
    segmentos.append(b);
    return b;
  });
  const marcar = () => botones.forEach((b, i) => b.setAttribute('aria-pressed', String(FRECUENCIAS[i] === frecuencia)));
  marcar();

  const calculo = crear('div');
  calculo.className = 'calculo';
  calculo.setAttribute('aria-live', 'polite');
  const mensaje = crear('p');
  mensaje.className = 'error';
  mensaje.setAttribute('role', 'alert');

  const lectura = crear('small');
  lectura.className = 'suave lectura';
  monto.rotulo.append(lectura);

  const actualizar = () => {
    const centavos = montoACentavos(monto.input.value);
    lectura.textContent = centavos === null ? '' : `= ${pesos(centavos)}`;
    const fin = parseFecha(fecha.input.value);
    const porcentaje = leerPorcentaje(inflacion.input.value);
    if (centavos === null || !fin || diasEntre(hoy, fin) <= 0 || Number.isNaN(porcentaje) || porcentaje > 100) {
      calculo.replaceChildren(crear('span', 'Completá el monto y una fecha límite futura para ver cuánto ahorrar.'));
      return;
    }
    const temporal: Meta = {
      id: meta?.id ?? 'nueva', nombre: '', centavos, inicio: meta?.inicio ?? fechaATexto(hoy), fin: fecha.input.value,
      frecuencia, inflacion: porcentaje || null,
    };
    const a = avanceMeta(temporal, aportesDeLaMeta, hoy);
    if (!a.cuotas) {
      calculo.replaceChildren(crear('span', a.estado === 'cumplida' ? 'Con lo aportado ya llegás a la meta.' : 'La fecha límite ya pasó.'));
      return;
    }
    const cuotas = a.cuotas;
    calculo.replaceChildren(
      crear('span', `Para llegar a ${pesos(a.objetivo)} tenés que ahorrar:`),
      ...FRECUENCIAS.map((f) => {
        const linea = crear('span', `${pesos(cuotas[f])} ${POR[f]}`);
        linea.className = f === frecuencia ? 'cuota-elegida' : 'cuota-otra';
        return linea;
      }),
    );
  };
  for (const c of [monto.input, fecha.input, inflacion.input]) c.addEventListener('input', actualizar);
  fecha.input.addEventListener('change', actualizar);

  const guardar = crear('button', 'Guardar');
  guardar.className = 'boton';
  const cancelar = crear('button', 'Cancelar') as HTMLButtonElement;
  cancelar.type = 'button';
  cancelar.className = 'boton secundario';
  cancelar.onclick = () => hoja.close();

  form.append(nombre.rotulo, monto.rotulo, fecha.rotulo, crear('h3', 'Ahorrar cada'), segmentos, inflacion.rotulo, calculo, mensaje, guardar, cancelar);

  if (meta) {
    const borrar = crear('button', 'Borrar meta') as HTMLButtonElement;
    borrar.type = 'button';
    borrar.className = 'peligro';
    let seguro = false;
    borrar.onclick = () => {
      if (!seguro) {
        seguro = true;
        borrar.textContent = aportesDeLaMeta.length
          ? `Tocá de nuevo para borrar: se pierden ${aportesDeLaMeta.length} ${aportesDeLaMeta.length === 1 ? 'aporte' : 'aportes'}`
          : 'Tocá de nuevo para borrar';
        return;
      }
      dm.borrarMeta(app.db, meta.id);
      guardado();
      hoja.close();
    };
    form.append(borrar);
  }

  form.onsubmit = (ev) => {
    ev.preventDefault();
    const centavos = montoACentavos(monto.input.value);
    if (centavos === null) {
      mensaje.textContent = 'El monto tiene que ser mayor que cero, por ejemplo 100000.';
      return;
    }
    const datos = { nombre: nombre.input.value, centavos, fin: fecha.input.value, frecuencia, inflacion: leerPorcentaje(inflacion.input.value) };
    try {
      if (meta) dm.actualizarMeta(app.db, meta.id, datos);
      else dm.crearMeta(app.db, datos, hoy);
    } catch (e) {
      mensaje.textContent = mensajeDe(e);
      return;
    }
    guardado();
    hoja.close();
  };

  hoja.replaceChildren(crear('h2', meta ? 'Editar meta' : 'Nueva meta'), form);
  actualizar();
  hoja.showModal();
  if (!meta) nombre.input.focus();
}

function abrirAportes(id: string) {
  const hoja = $<HTMLDialogElement>('hoja-aporte');
  hoja.dataset.id = id;
  pintarAportes();
  if (!hoja.open) hoja.showModal();
}

function pintarAportes() {
  const hoja = $<HTMLDialogElement>('hoja-aporte');
  const meta = dm.listarMetas(app.db).find((m) => m.id === hoja.dataset.id);
  if (!meta) { hoja.close(); return; }
  const hoy = new Date();
  const lista = dm.listarAportes(app.db).filter((a) => a.meta === meta.id);
  const avance = avanceMeta(meta, lista, hoy);

  const cabecera = crear('div');
  cabecera.className = 'hoja-cabecera';
  const resumen = crear('p', `${pesos(avance.aportado)} de ${pesos(avance.objetivo)}`);
  resumen.className = 'suave';
  cabecera.append(crear('h2', meta.nombre), resumen);

  const partes: Node[] = [cabecera, crear('h3', 'Aportes')];
  if (lista.length === 0) {
    const vacio = crear('p', 'Todavía no hay aportes. Tocá "Aporté" cuando ahorres lo que te toca.');
    vacio.className = 'suave';
    partes.push(vacio);
  } else {
    const filas = crear('ul');
    filas.className = 'grupo';
    for (const a of lista) {
      const fila = crear('li');
      fila.className = 'fila';
      const quitar = crear('button', 'Quitar');
      quitar.className = 'enlace peligro';
      quitar.setAttribute('aria-label', `Quitar el aporte de ${pesos(a.centavos)} del ${fechaCorta(a.fecha)}`);
      quitar.onclick = () => { dm.borrarAporte(app.db, a.id); guardado(); pintarAportes(); };
      fila.append(crear('span', a.movimiento ? `${fechaCorta(a.fecha)} · de un traspaso` : fechaCorta(a.fecha)), crear('span', pesos(a.centavos)), quitar);
      filas.append(fila);
    }
    partes.push(filas);
  }
  const listo = crear('button', 'Listo');
  listo.className = 'boton secundario';
  listo.onclick = () => hoja.close();
  partes.push(listo);
  hoja.replaceChildren(...partes);
}
