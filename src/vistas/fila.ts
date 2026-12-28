import { crear, fechaYHora, horaDe, plata, svg } from '../dom';
import { etiquetaOperacion, tipoDe, tituloDe, type Movimiento } from '../logica';

export function textoMonto(m: Movimiento, yo: string): { texto: string; clase: string } {
  const monto = plata(m.monto - m.devuelto, m.moneda);
  const tipo = tipoDe(m, yo);
  if (tipo === 'gasto') return { texto: `−${monto}`, clase: 'gasto' };
  if (tipo === 'ingreso') return { texto: `+${monto}`, clase: 'ingreso' };
  return { texto: monto, clase: 'suave' };
}

const TONOS = 8;

export function tonoDe(clave: string): number {
  let h = 0;
  for (const c of clave) h = (h * 31 + c.codePointAt(0)!) % 997;
  return h % TONOS;
}

export function inicialDe(titulo: string): string {
  const letra = [...titulo.normalize('NFD').replace(/\p{Diacritic}/gu, '')].find((c) => /[\p{L}\p{N}]/u.test(c));
  return (letra ?? '·').toUpperCase();
}

function iconoMovimiento(m: Movimiento, tipo: string, pendiente: boolean): HTMLElement {
  const icono = crear('span');
  icono.setAttribute('aria-hidden', 'true');
  if (tipo === 'gasto') {
    icono.className = `mov-icono ${pendiente ? 'tono-pendiente' : `tono-${tonoDe(m.categoria ?? '')}`}`;
    icono.textContent = inicialDe(tituloDe(m));
    return icono;
  }
  icono.className = `mov-icono ${tipo === 'ingreso' ? 'tono-ingreso' : 'tono-traspaso'}`;
  const dibujo = svg('svg', { viewBox: '0 0 24 24' });
  dibujo.append(svg('path', { d: tipo === 'ingreso' ? 'M7 7l10 10M17 9v8H9' : 'M7 10h11l-3-3M17 14H6l3 3' }));
  icono.append(dibujo);
  return icono;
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
  const sub = crear('span');
  sub.className = 'mov-sub';
  const categoria = crear('span', detalle);
  if (pendiente) categoria.className = 'pendiente';
  sub.append(`${momento} · `, categoria, ` · ${etiquetaOperacion(m.operacion)}`);
  const titulo = crear('span', tituloDe(m));
  titulo.className = 'mov-titulo';
  texto.append(titulo, sub);
  const importe = crear('span', monto.texto);
  importe.className = `mov-monto ${monto.clase}`.trim();
  boton.append(iconoMovimiento(m, tipo, pendiente), texto, importe);
  boton.onclick = alTocar;
  const li = crear('li');
  li.append(boton);
  return li;
}
