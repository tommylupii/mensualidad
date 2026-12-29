import { app, estado, persistir } from '../contexto';
import * as bd from '../db';
import { $, crear, fechaYHora, plata } from '../dom';
import { cuenta, desdeConteo, inicioPeriodo, reinicioMensual, tipoDe, tituloDe } from '../logica';
import { textoMonto } from './fila';
import { alEmpezarDeCero } from './topes';

export function iniciarConteo() {
  const hoja = $<HTMLDialogElement>('hoja-conteo');
  hoja.addEventListener('click', (e) => { if (e.target === hoja) hoja.close(); });
}

async function fijar(valor: string, mensaje: string) {
  bd.escribir(app.db, 'conteo_desde', valor);
  await persistir().catch(() => undefined);
  app.refrescar();
  $<HTMLDialogElement>('hoja-conteo').close();
  estado(mensaje);
  alEmpezarDeCero();
}

export function abrirConteo() {
  const hoja = $<HTMLDialogElement>('hoja-conteo');
  const ahora = new Date();
  const yo = bd.leer(app.db, 'usuario');
  const mensual = reinicioMensual(bd.leer(app.db, 'reinicio_mensual'));
  const activo = desdeConteo(bd.leer(app.db, 'conteo_desde'), ahora, mensual);

  const desdeAhora = crear('button', 'Desde ahora');
  desdeAhora.className = 'boton';
  desdeAhora.onclick = () => void fijar(new Date().toISOString(), 'El Resumen cuenta desde ahora.');

  const ayuda = crear('p', mensual
    ? 'El Resumen, el presupuesto y los gastos por categoría cuentan solo desde el punto que elijas, hasta fin de mes. No se borra ningún movimiento y el mes que viene arranca de cero como siempre.'
    : 'El Resumen, el presupuesto y los gastos por categoría cuentan solo desde el punto que elijas, sin vencer. No se borra ningún movimiento.');
  ayuda.className = 'suave';
  const partes: Node[] = [crear('h2', 'Empezar de cero'), ayuda, desdeAhora, crear('h3', mensual ? 'O desde un movimiento de este mes' : 'O desde un movimiento reciente')];

  const delMes = bd.listar(app.db).filter((m) => cuenta(m) && (!mensual || new Date(m.fecha) >= inicioPeriodo('mes', ahora))).slice(0, 40);
  if (delMes.length === 0) {
    const vacio = crear('p', mensual ? 'Todavía no hay movimientos este mes.' : 'Todavía no hay movimientos.');
    vacio.className = 'suave';
    partes.push(vacio);
  }
  const ul = crear('ul');
  ul.className = 'grupo';
  for (const m of delMes) {
    const fila = crear('button');
    fila.className = 'fila fila-boton';
    const izquierda = crear('span', tituloDe(m));
    const cuando = crear('small', fechaYHora(new Date(m.fecha), { day: 'numeric', month: 'short' }));
    cuando.className = 'suave';
    izquierda.append(cuando);
    const monto = textoMonto(m, yo);
    const derecha = crear('span', monto.texto);
    derecha.className = monto.clase;
    fila.append(izquierda, derecha);
    fila.setAttribute('aria-label', `Contar desde ${tituloDe(m)}, ${tipoDe(m, yo)}, ${plata(m.monto - m.devuelto, m.moneda)}`);
    fila.onclick = () => void fijar(m.fecha, 'El Resumen cuenta desde ese movimiento.');
    const li = crear('li');
    li.append(fila);
    ul.append(li);
  }
  if (delMes.length) partes.push(ul);

  if (activo) {
    const volver = crear('button', mensual ? 'Volver a contar todo el mes' : 'Volver a contar todo');
    volver.className = 'enlace';
    volver.onclick = () => void fijar('', 'El Resumen cuenta todo el mes.');
    partes.push(volver);
  }
  const buscar = crear('button', 'Elegir otro movimiento en Movimientos…');
  buscar.className = 'enlace';
  buscar.onclick = () => {
    hoja.close();
    document.querySelector<HTMLElement>('[data-vista="movs"]')?.click();
    estado('Buscá el movimiento y tocá «Empezar a contar desde acá».');
  };
  partes.push(buscar);
  const cancelar = crear('button', 'Cancelar');
  cancelar.className = 'boton secundario';
  cancelar.onclick = () => hoja.close();
  partes.push(cancelar);
  hoja.replaceChildren(...partes);
  if (!hoja.open) hoja.showModal();
}
