import { describe, expect, it } from 'vitest';
import { debeCerrar } from '../src/hojas';

describe('cuándo se cierra una ventana al deslizarla', () => {
  it('no se cierra si no se movió o se movió hacia arriba', () => {
    expect(debeCerrar(0, 300, 600)).toBe(false);
    expect(debeCerrar(-80, 100, 600)).toBe(false);
  });

  it('un arrastre corto y lento vuelve a su lugar', () => {
    expect(debeCerrar(40, 800, 600)).toBe(false);
    expect(debeCerrar(100, 900, 600)).toBe(false);
  });

  it('un arrastre largo la cierra, aunque sea lento', () => {
    expect(debeCerrar(150, 2000, 600)).toBe(true);
  });

  it('un tirón rápido la cierra aunque sea corto', () => {
    expect(debeCerrar(60, 80, 600)).toBe(true);
  });

  it('en una ventana baja alcanza con menos recorrido', () => {
    expect(debeCerrar(60, 1000, 150)).toBe(true);
    expect(debeCerrar(40, 1000, 150)).toBe(false);
  });

  it('un tirón rapidísimo de muy pocos píxeles es un toque, no un cierre', () => {
    expect(debeCerrar(20, 10, 600)).toBe(false);
  });
});
