import { app, error, estado as avisar, persistir } from '../contexto';
import * as da from '../dbahorros';
import { $, crear, fechaLarga, plataAuto, svg } from '../dom';
import { avanceAhorro, type Ahorro, type EstadoAhorro } from '../ahorros';
import { montoACentavos } from '../logica';
import { conectarMonto, formatearMonto } from '../monto';
import { FRECUENCIAS, fechaATexto, parseFecha, type Frecuencia } from '../metas';
import { campo } from './metas';

const ROTULO_ESTADO: Record<EstadoAhorro, string> = { al_dia: 'Al día', pendiente: 'Falta este período', atrasado: 'Atrasado' };
const CLASE_ESTADO: Record<EstadoAhorro, string> = { al_dia: 'meta-al_dia', pendiente: 'meta-pendiente', atrasado: 'meta-atrasada' };
const POR: Record<Frecuencia, string> = { dia: 'por día', semana: 'por semana', mes: 'por mes' };
const ROTULO_FRECUENCIA: Record<Frecuencia, string> = { dia: 'Día', semana: 'Semana', mes: 'Mes' };

const pesos = (centavos: number) => plataAuto(centavos / 100, 'ARS');
const mensajeDe = (e: unknown) => (e instanceof Error ? e.message : String(e));

function guardado() {
  void persistir().catch(error);
  app.refrescar();
}

export function iniciarAhorros() {
  $('nuevo-ahorro').onclick = () => abrirEditor(null);
  const hoja = $<HTMLDialogElement>('hoja-ahorro');
  hoja.addEventListener('click', (e) => { if (e.target === hoja) hoja.close(); });
}

export function dibujarAhorros() {
  const hoy = new Date();
  const planes = da.listarAhorros(app.db);
  const marcas = da.listarMarcas(app.db);
  $('ahorros-vacio').hidden = planes.length > 0;
  $('ahorros').replaceChildren(...planes.map((p) => tarjeta(p, hoy, marcas.some((m) => m.ahorro === p.id))));
}

function tarjeta(p: Ahorro, hoy: Date, tieneMarcas: boolean) {
  const inicio = parseFecha(p.inicio) as Date;
  const a = avanceAhorro(p, inicio, da.listarMarcas(app.db), hoy);
  const li = crear('li');
  li.className = `tarjeta meta ${CLASE_ESTADO[a.estado]}`;

  const cabecera = crear('div');
  cabecera.className = 'meta-cabecera';
  const nombre = crear('button', p.nombre);
  nombre.className = 'meta-nombre';
  nombre.setAttribute('aria-label', `Editar el ahorro ${p.nombre}`);
  nombre.onclick = () => abrirEditor(p);
  const estado = crear('span', ROTULO_ESTADO[a.estado]);
  estado.className = 'meta-estado';
  cabecera.append(nombre, estado);

  const montos = crear('p', `${pesos(a.ahorrado)} ahorrados de ${pesos(a.debido)} que tocaba`);
  montos.className = 'meta-montos';
  const porcentaje = a.debido === 0 ? 100 : Math.min(100, (a.ahorrado / a.debido) * 100);
  const barra = svg('svg', { 'aria-hidden': 'true' });
  barra.append(
    svg('rect', { class: 'pista', width: '100%', height: 8, rx: 4 }),
    svg('rect', { class: 'relleno', width: `${Math.max(porcentaje, 1)}%`, height: 8, rx: 4 }),
  );

  const desde = fechaLarga(inicio, { day: 'numeric', month: 'short', year: 'numeric' });
  const situacion = a.falta > 0
    ? `Te faltan ${pesos(a.falta)}${a.cuotasFaltan > 1 ? ` (${a.cuotasFaltan} veces)` : ''}`
    : a.adelanto > 0 ? `Vas ${pesos(a.adelanto)} adelantado` : 'No te falta nada por ahora';
  const nota = crear('p', `${pesos(p.centavos)} ${POR[p.frecuencia]} · desde el ${desde} · ${situacion}`);
  nota.className = 'meta-nota';

  const pie = crear('div');
  pie.className = 'meta-pie';
  const ahorre = crear('button', `Ya ahorré ${pesos(p.centavos)}`);
  ahorre.className = 'boton';
  ahorre.setAttribute('aria-label', `Ya ahorré ${pesos(p.centavos)} en ${p.nombre}`);
  ahorre.onclick = () => {
    da.marcarAhorro(app.db, p.id, fechaATexto(new Date()));
    guardado();
    avisar(`Anotado: ${pesos(p.centavos)} en ${p.nombre}.`);
  };
  pie.append(ahorre);

  const acciones = crear('div');
  acciones.className = 'meta-acciones';
  const botones: HTMLButtonElement[] = [];
  if (tieneMarcas) {
    const deshacer = crear('button', 'Deshacer el último') as HTMLButtonElement;
    deshacer.onclick = () => {
      if (da.deshacerMarca(app.db, p.id)) guardado();
    };
    botones.push(deshacer);
  }
  const editar = crear('button', 'Editar') as HTMLButtonElement;
  editar.onclick = () => abrirEditor(p);
  const borrar = crear('button', 'Borrar') as HTMLButtonElement;
  borrar.className = 'peligro';
  let seguro = false;
  borrar.onclick = () => {
    if (!seguro) {
      seguro = true;
      borrar.textContent = 'Tocá de nuevo para borrar';
      setTimeout(() => { seguro = false; borrar.textContent = 'Borrar'; }, 4000);
      return;
    }
    da.borrarAhorro(app.db, p.id);
    guardado();
    avisar(`Ahorro ${p.nombre} borrado.`);
  };
  botones.push(editar, borrar);
  for (const b of botones) b.classList.add('enlace');
  acciones.append(...botones);

  li.append(cabecera, montos, barra, nota, pie, acciones);
  return li;
}

function abrirEditor(plan: Ahorro | null) {
  const hoja = $<HTMLDialogElement>('hoja-ahorro');
  let frecuencia: Frecuencia = plan?.frecuencia ?? 'semana';

  const form = crear('form') as HTMLFormElement;
  form.noValidate = true;
  const nombre = campo('Nombre', 'text', plan?.nombre ?? '', { maxLength: 40, placeholder: 'Por ejemplo, Fondo de emergencia' });
  nombre.input.autocapitalize = 'sentences';
  const monto = campo('Monto a ahorrar cada vez, en pesos', 'text', plan ? formatearMonto(String(plan.centavos / 100).replace('.', ','), 0).texto : '', { placeholder: '5.000' });
  monto.input.inputMode = 'decimal';
  conectarMonto(monto.input);

  const segmentos = crear('div');
  segmentos.className = 'segmentos';
  segmentos.setAttribute('role', 'group');
  segmentos.setAttribute('aria-label', 'Cada cuánto ahorrar');
  const botones = FRECUENCIAS.map((f) => {
    const b = crear('button', ROTULO_FRECUENCIA[f]) as HTMLButtonElement;
    b.type = 'button';
    b.onclick = () => { frecuencia = f; marcar(); };
    segmentos.append(b);
    return b;
  });
  const marcar = () => botones.forEach((b, i) => b.setAttribute('aria-pressed', String(FRECUENCIAS[i] === frecuencia)));
  marcar();

  const ayuda = crear('p', plan
    ? 'Si cambiás el monto o la frecuencia, el cambio cuenta desde el día en que empezaste.'
    : 'Cada día, semana (de lunes a domingo) o mes tenés que ahorrar este monto. Lo que no ahorres se suma al período siguiente.');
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

  form.append(nombre.rotulo, monto.rotulo, crear('h3', 'Ahorrar cada'), segmentos, ayuda, mensaje, guardar, cancelar);

  if (plan) {
    const borrar = crear('button', 'Borrar ahorro') as HTMLButtonElement;
    borrar.type = 'button';
    borrar.className = 'peligro';
    let seguro = false;
    borrar.onclick = () => {
      if (!seguro) {
        seguro = true;
        borrar.textContent = 'Tocá de nuevo para borrar: se pierde lo anotado';
        return;
      }
      da.borrarAhorro(app.db, plan.id);
      guardado();
      hoja.close();
    };
    form.append(borrar);
  }

  form.onsubmit = (ev) => {
    ev.preventDefault();
    const centavos = montoACentavos(monto.input.value);
    if (centavos === null) {
      mensaje.textContent = 'El monto tiene que ser mayor que cero, por ejemplo 5000.';
      return;
    }
    try {
      if (plan) da.actualizarAhorro(app.db, plan.id, { nombre: nombre.input.value, centavos, frecuencia });
      else da.crearAhorro(app.db, { nombre: nombre.input.value, centavos, frecuencia }, new Date());
    } catch (e) {
      mensaje.textContent = mensajeDe(e);
      return;
    }
    guardado();
    hoja.close();
  };

  hoja.replaceChildren(crear('h2', plan ? 'Editar ahorro' : 'Nuevo ahorro'), form);
  hoja.showModal();
  if (!plan) nombre.input.focus();
}
