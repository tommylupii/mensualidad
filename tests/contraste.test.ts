import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('../src/estilo.css', import.meta.url), 'utf8');
const raiz = /:root\s*\{([^}]*)\}/.exec(css)![1];
const t = Object.fromEntries([...raiz.matchAll(/--([a-z-]+):\s*(#[0-9a-fA-F]{6})\b/g)].map((m) => [m[1], m[2]]));

const luz = (h: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contraste = (a: string, b: string) => {
  const [x, y] = [luz(a), luz(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

describe('tema nocturno único', () => {
  it('no depende del tema del teléfono', () => {
    expect(css).not.toContain('prefers-color-scheme');
    expect(raiz).toContain('color-scheme: dark');
  });

  it.each([
    ['texto', 'tarjeta'], ['texto', 'fondo'], ['suave', 'tarjeta'], ['suave', 'fondo'],
    ['acento', 'tarjeta'], ['acento', 'fondo'], ['tinte-texto', 'tinte'], ['gasto', 'tarjeta'], ['ingreso', 'tarjeta'],
    ['aviso', 'tarjeta'], ['peligro', 'tarjeta'], ['gasto', 'fondo'], ['ingreso', 'fondo'],
  ])('%s sobre %s llega a 4,5:1', (texto, fondo) => {
    expect(contraste(t[texto], t[fondo])).toBeGreaterThanOrEqual(4.5);
  });

  it('el texto de los botones se lee sobre el color del botón (7:1)', () => {
    expect(contraste(t['sobre-boton'], t.boton)).toBeGreaterThanOrEqual(7);
  });

  it('las barras de los gráficos se distinguen de su fondo (3:1)', () => {
    expect(contraste(t.barra, t.tarjeta)).toBeGreaterThanOrEqual(3);
  });
});
