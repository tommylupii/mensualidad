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
  try { return n.toLocaleString('es-AR', { style: 'currency', currency: moneda }); }
  catch { return `${moneda} ${n.toFixed(2)}`; }
};

export const fechaLarga = (d: Date, opciones: Intl.DateTimeFormatOptions) =>
  d.toLocaleDateString('es-AR', opciones);
