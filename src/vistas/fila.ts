import { crear, fechaYHora, horaDe, plata } from '../dom';
import { etiquetaOperacion, tipoDe, tituloDe, type Movimiento } from '../logica';

export function textoMonto(m: Movimiento, yo: string): { texto: string; clase: string } {
  const monto = plata(m.monto - m.devuelto, m.moneda);
  const tipo = tipoDe(m, yo);
  if (tipo === 'gasto') return { texto: `−${monto}`, clase: 'gasto' };
  if (tipo === 'ingreso') return { texto: `+${monto}`, clase: 'ingreso' };
  return { texto: monto, clase: 'suave' };
}

export function filaMovimiento(m: Movimiento, yo: string, nombres: Map<string, string>, alTocar: () => void, conDia = false) {
  const tipo = tipoDe(m, yo);
  const pendiente = tipo === 'gasto' && !(m.categoria && nombres.has(m.categoria));
  const detalle = tipo === 'gasto'
    ? (m.categoria && nombres.get(m.categoria)) || 'Sin categoría'
    : tipo === 'ingreso' ? 'Ingreso' : 'Traspaso';

  const monto = textoMonto(m, yo);
  const boton = crear('button');
  boton.className = 'mov';
  const texto = crear('span');
  texto.className = 'mov-texto';
  const cuando = new Date(m.fecha);
  const momento = conDia ? fechaYHora(cuando, { day: 'numeric', month: 'short' }).replace('.,', ',') : horaDe(cuando);
  const sub = crear('span', `${momento} · ${detalle} · ${etiquetaOperacion(m.operacion)}`);
  sub.className = pendiente ? 'mov-sub pendiente' : 'mov-sub';
  const titulo = crear('span', tituloDe(m));
  titulo.className = 'mov-titulo';
  texto.append(titulo, sub);
  const importe = crear('span', monto.texto);
  importe.className = `mov-monto ${monto.clase}`.trim();
  boton.append(texto, importe);
  boton.onclick = alTocar;
  const li = crear('li');
  li.append(boton);
  return li;
}
