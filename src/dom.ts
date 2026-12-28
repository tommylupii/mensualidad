export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export const crear = (etiqueta: string, texto = '') =>
  Object.assign(document.createElement(etiqueta), { textContent: texto });

const SVG = 'http://www.w3.org/2000/svg';

export const svg = (tag: string, atributos: Record<string, string | number>, texto?: string) => {
  const e = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(atributos)) e.setAttribute(k, String(v));
  if (texto !== undefined) e.textContent = texto;
  return e;
};

export const plata = (n: number, moneda: string) => {
  const entero = Math.round(n * 100) % 100 === 0;
  const decimales = entero ? 0 : 2;
  try {
    return n.toLocaleString('es-AR', {
      style: 'currency', currency: moneda, minimumFractionDigits: decimales, maximumFractionDigits: decimales,
    });
  } catch { return `${moneda} ${n.toFixed(decimales)}`; }
};

export const fechaLarga = (d: Date, opciones: Intl.DateTimeFormatOptions) =>
  d.toLocaleDateString('es-AR', opciones);

export const horaDe = (d: Date) =>
  d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false });

export const fechaYHora = (d: Date, opciones: Intl.DateTimeFormatOptions) =>
  `${fechaLarga(d, opciones)}, ${horaDe(d)}`;

export function etiquetaDia(d: Date, hoy = new Date()): string {
  const inicio = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const dias = Math.round((inicio(hoy) - inicio(d)) / 86_400_000);
  if (dias === 0) return 'Hoy';
  if (dias === 1) return 'Ayer';
  return fechaLarga(d, { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '');
}

export const nombreMes = (d: Date) => {
  const texto = fechaLarga(d, { month: 'long', year: 'numeric' });
  return texto.charAt(0).toUpperCase() + texto.slice(1);
};

export const plataCorta = (n: number, moneda: string) => {
  try { return n.toLocaleString('es-AR', { style: 'currency', currency: moneda, maximumFractionDigits: 0 }); }
  catch { return `${moneda} ${Math.round(n)}`; }
};

export const plataAuto = (n: number, moneda: string) => (Math.abs(n) >= 100 || Number.isInteger(n) ? plataCorta(n, moneda) : plata(n, moneda));

export function crearVacio(texto: string, trazo: string): HTMLElement {
  const caja = document.createElement('div');
  caja.className = 'vacio vacio-grande';
  const icono = document.createElement('span');
  icono.className = 'vacio-icono';
  icono.setAttribute('aria-hidden', 'true');
  const dibujo = svg('svg', { viewBox: '0 0 24 24' });
  dibujo.append(svg('path', { d: trazo }));
  icono.append(dibujo);
  const parrafo = document.createElement('p');
  parrafo.textContent = texto;
  caja.append(icono, parrafo);
  return caja;
}
