import { describe, expect, it, vi } from 'vitest';
import { abrirSellado, azar, claveConCodigo, claveConLlave, crearCabecera, nuevoCodigo, sellar } from '../src/cifrado';

const guardados: unknown[] = [];
vi.mock('../src/almacen', () => ({
  guardarArchivo: async (b: Uint8Array) => { guardados.push(b[0]); },
  guardarBoveda: async (b: unknown) => { guardados.push(b); },
  quitarBoveda: async () => undefined,
}));

const datos = () => new TextEncoder().encode('datos de prueba');

describe('cifrado', () => {
  it('abre con la llave y con el código lo que se selló', async () => {
    const secreto = azar(32);
    const codigo = nuevoCodigo();
    const { cabecera, clave } = await crearCabecera(azar(16), azar(32), secreto, codigo);
    const sellado = await sellar(clave, datos());
    expect(await abrirSellado(await claveConLlave(cabecera, secreto), sellado)).toEqual(datos());
    expect(await abrirSellado(await claveConCodigo(cabecera, codigo.toLowerCase().replaceAll('-', ' ')), sellado)).toEqual(datos());
  });

  it('rechaza una llave o un código ajenos', async () => {
    const { cabecera } = await crearCabecera(azar(16), azar(32), azar(32), nuevoCodigo());
    await expect(claveConLlave(cabecera, azar(32))).rejects.toThrow();
    await expect(claveConCodigo(cabecera, nuevoCodigo())).rejects.toThrow();
  });

  it('no repite el vector al volver a sellar', async () => {
    const { clave } = await crearCabecera(azar(16), azar(32), azar(32), nuevoCodigo());
    expect((await sellar(clave, datos())).iv).not.toEqual((await sellar(clave, datos())).iv);
  });

  it('genera un código de 24 letras en grupos de 4', () => {
    expect(nuevoCodigo()).toMatch(/^([A-HJ-NP-Z2-9]{4}-){5}[A-HJ-NP-Z2-9]{4}$/);
  });

  it('guarda en el orden en que se pidió', async () => {
    const { app, persistir } = await import('../src/contexto');
    let n = 0;
    app.db = { export: () => new Uint8Array([++n]) } as never;
    await Promise.all([persistir(), persistir(), persistir()]);
    expect(guardados).toEqual([1, 2, 3]);
  });
});
