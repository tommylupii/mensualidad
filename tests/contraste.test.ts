import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('../src/estilo.css', import.meta.url), 'utf8');
const bloque = (inicio: string) => {
  const desde = css.indexOf(inicio);
  return css.slice(desde, css.indexOf('}', desde));
};
const colores = (texto: string) => Object.fromEntries([...texto.matchAll(/--([a-z-]+):\s*(#[0-9a-fA-F]{6})\b/g)].map((m) => [m[1], m[2]]));
const claro = colores(bloque(':root {'));
const oscuro = { ...claro, ...colores(bloque('@media (prefers-color-scheme: dark)')) };

const luz = (h: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contraste = (a: string, b: string) => {
  const [x, y] = [luz(a), luz(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

const temas = { claro, oscuro };
describe.each(Object.entries(temas))('contraste en modo %s', (_nombre, t) => {
  it.each([
    ['texto', 'tarjeta'], ['texto', 'fondo'], ['suave', 'tarjeta'], ['suave', 'fondo'],
    ['acento', 'tarjeta'], ['acento', 'fondo'], ['tinte-texto', 'tinte'], ['gasto', 'tarjeta'], ['ingreso', 'tarjeta'], ['aviso', 'tarjeta'],
  ])('%s sobre %s llega a 4,5:1', (texto, fondo) => {
    expect(contraste(t[texto], t[fondo])).toBeGreaterThanOrEqual(4.5);
  });

  it('el texto blanco sobre los botones llega a 4,5:1', () => {
    expect(contraste('#ffffff', t.boton)).toBeGreaterThanOrEqual(4.5);
  });
});
