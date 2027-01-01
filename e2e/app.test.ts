import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import puppeteer, { type Browser, type Page } from 'puppeteer-core';
import { build, preview, type PreviewServer } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const CHROME = process.env.CHROME_PATH ??
  ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync);

if (!CHROME && process.env.CI) throw new Error('No se encontró Chrome para las pruebas en el navegador.');

const DESFASE = new Date(2026, 5, 17, 15).getTime() - Date.now();
const ahora = () => new Date(Date.now() + DESFASE);

const dia = (n: number) => {
  const d = new Date(ahora().getTime() - n * 86_400_000);
  d.setHours(12, 0, 0, 0);
  return d.toISOString();
};
const pago = (id: number, n: number, extra: object = {}) => ({
  id, date_created: dia(n), transaction_amount: 1000 + id * 137, currency_id: 'ARS', status: 'approved',
  operation_type: 'regular_payment', payer_id: 111, collector_id: 222, description: 'Pago', ...extra,
});
const PAGOS = [
  ...[1, 2, 3, 4, 5].map((i) => pago(i, i % 3, { description: i % 2 ? 'Supermercado Día' : 'Café Martínez' })),
  pago(6, 1, { description: 'Kiosco <b>24hs</b>' }),
  pago(7, 2, { description: 'Netflix', operation_type: 'recurring_payment' }),
  pago(8, 4, { description: '', operation_type: 'money_transfer' }),
  pago(9, 5, { description: 'Sueldo', payer_id: 222, collector_id: 111, operation_type: 'money_transfer', transaction_amount: 450000 }),
  pago(10, 8, { description: 'Supermercado Día' }),
  pago(11, 9, { description: 'Supermercado Día' }),
  pago(12, 40, { description: 'Compra vieja' }),
  pago(13, 3, { description: '', operation_type: 'account_fund', collector_id: 111, payer_id: 111 }),
  pago(14, 0, { description: 'Gimnasio' }),
];
const GASTOS_PENDIENTES = 12;
const GIMNASIO = 1000 + 14 * 137;

const suite = CHROME ? describe : describe.skip;

suite('app en el navegador', () => {
  let carpeta = '';
  let servidor: PreviewServer;
  let url = '';
  let navegador: Browser;

  beforeAll(async () => {
    carpeta = mkdtempSync(join(tmpdir(), 'mensualidad-e2e-'));
    await build({ logLevel: 'silent', build: { outDir: join(carpeta, 'sitio'), emptyOutDir: true } });
    servidor = await preview({ logLevel: 'silent', preview: { port: 0 }, build: { outDir: join(carpeta, 'sitio') } });
    url = servidor.resolvedUrls!.local[0];
    navegador = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });
  });

  afterAll(async () => {
    await navegador?.close();
    await new Promise<void>((ok) => (servidor ? servidor.httpServer.close(() => ok()) : ok()));
    rmSync(carpeta, { recursive: true, force: true });
  });

  async function abrir(extras: object[] = []) {
    const contexto = await navegador.createBrowserContext();
    const p = await contexto.newPage();
    await p.evaluateOnNewDocument((desfase) => {
      const Original = Date;
      class Fijada extends Original {
        constructor(...a: unknown[]) {
          if (a.length === 0) super(Original.now() + desfase);
          else super(...(a as [number]));
        }
        static now() { return Original.now() + desfase; }
      }
      (window as unknown as { Date: unknown }).Date = Fijada;
    }, DESFASE);
    await p.setViewport({ width: 390, height: 844 });
    const problemas: string[] = [];
    p.on('pageerror', (e) => problemas.push(String(e)));
    p.on('console', (m) => {
      if (m.type() === 'error' && !m.text().includes('Failed to load resource')) problemas.push(m.text());
    });
    await p.setRequestInterception(true);
    p.on('request', (r) => {
      if (!r.url().startsWith('https://api.mercadopago.com')) return void r.continue();
      const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization' };
      if (r.method() === 'OPTIONS') return void r.respond({ status: 200, headers: cors });
      void r.respond({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify({ paging: { total: PAGOS.length + extras.length }, results: [...PAGOS, ...extras] }) });
    });
    return { p, problemas, cerrar: () => contexto.close() };
  }

  const estado = (p: Page, texto: string) =>
    p.waitForFunction((t) => document.querySelector('#estado')!.textContent!.includes(t), { timeout: 10_000 }, texto);
  const ir = (p: Page, vista: string) => p.evaluate((v) => {
    (document.querySelector(`[data-vista="${v}"]`) as HTMLElement).click();
    if (v === 'ajustes') document.querySelectorAll<HTMLDetailsElement>('#vista-ajustes details').forEach((d) => { d.open = true; });
  }, vista);
  const recargar = async (p: Page) => {
    await p.evaluate(() => new Promise<void>((listo, mal) => {
      setTimeout(() => {
        const r = indexedDB.open('mensualidad', 1);
        r.onerror = () => mal(r.error);
        r.onsuccess = () => {
          const t = r.result.transaction('archivos', 'readwrite');
          t.objectStore('archivos').get('db');
          t.oncomplete = () => { r.result.close(); listo(); };
          t.onerror = () => mal(t.error);
        };
      }, 100);
    }));
    await p.reload();
  };
  const cerrada = (p: Page, id: string) => p.waitForFunction((i) => !(document.getElementById(i) as HTMLDialogElement).open, { timeout: 10_000 }, id);
  const visible = (p: Page, selector: string) =>
    p.$eval(selector, (e) => getComputedStyle(e).display !== 'none' && !e.parentElement?.closest('[hidden]'));
  const texto = (p: Page, selector: string) => p.$eval(selector, (e) => e.textContent ?? '');
  const tocar = async (p: Page, contenedor: string, rotulo: string) => {
    await p.waitForFunction((c, t) => [...document.querySelectorAll(`${c} button`)].some((b) => b.textContent!.trim().startsWith(t)), {}, contenedor, rotulo);
    await p.$$eval(`${contenedor} button`, (bs, t) => (bs.find((b) => b.textContent!.trim().startsWith(t)) as HTMLElement).click(), rotulo);
  };

  async function conectar(p: Page) {
    await p.goto(url);
    await estado(p, 'Cargá tu token');
    await p.type('#token', 'APP_USR-1-2-abc-111');
    await p.click('#config button.boton');
    await estado(p, 'Sincronizado');
  }

  it('sincroniza, muestra el resumen y no genera errores de seguridad', async () => {
    const { p, problemas, cerrar } = await abrir();
    try {
      await conectar(p);
      await ir(p, 'resumen');
      expect(await texto(p, '#resumen-pendientes-texto')).toBe(`${GASTOS_PENDIENTES} gastos sin categoría`);
      expect(await visible(p, '#resumen-pendientes')).toBe(true);
      expect(await texto(p, '#resumen-ingresos')).toContain('450.000');
      expect(await p.$('#lista img')).toBeNull();
      expect(problemas).toEqual([]);
    } finally { await cerrar(); }
  });

  it('categoriza uno y todos los iguales, y lo deshace', async () => {
    const { p, cerrar } = await abrir();
    try {
      await conectar(p);
      await ir(p, 'resumen');
      await p.click('#resumen-categorizar');
      const pantalla = () => texto(p, '#categorizar');
      expect(await pantalla()).toContain('Supermercado Día');
      expect(await pantalla()).not.toContain('Aplicar también');
      await tocar(p, '#categorizar', 'Supermercado');
      expect(await pantalla()).toContain(`${GASTOS_PENDIENTES - 5} gastos sin categoría`);
      await tocar(p, '#categorizar', 'Deshacer');
      expect(await pantalla()).toContain(`${GASTOS_PENDIENTES} gastos sin categoría`);
    } finally { await cerrar(); }
  });

  it('la hoja de detalle cambia categoría y tipo, y los cambios sobreviven a recargar', async () => {
    const { p, cerrar } = await abrir();
    try {
      await conectar(p);
      await ir(p, 'movs');
      await p.waitForFunction(() => [...document.querySelectorAll('#lista .mov')].some((b) => b.textContent!.includes('Netflix')));
      await p.$$eval('#lista .mov', (bs) => (bs.find((b) => b.textContent!.includes('Netflix')) as HTMLElement).click());
      await editar(p);
      await tocar(p, '#hoja', 'Suscripciones');
      await p.keyboard.press('Escape');
      await cerrada(p, 'hoja');
      expect(await p.$$eval('#lista .mov', (bs) => bs.find((b) => b.textContent!.includes('Netflix'))!.textContent)).toContain('Suscripciones');

      await p.waitForFunction(() => [...document.querySelectorAll('#lista .mov')].some((b) => b.textContent!.includes('Sueldo')));
      await p.$$eval('#lista .mov', (bs) => (bs.find((b) => b.textContent!.includes('Sueldo')) as HTMLElement).click());
      await editar(p);
      await tocar(p, '#hoja .segmentos', 'Traspaso');
      await p.keyboard.press('Escape');

      await recargar(p);
      await estado(p, 'Sincronizado');
      await ir(p, 'movs');
      const filas = await p.$$eval('#lista .mov', (bs) => bs.map((b) => b.textContent!));
      expect(filas.find((f) => f.includes('Netflix'))).toContain('Suscripciones');
      expect(filas.find((f) => f.includes('Sueldo'))).toContain('Traspaso');
    } finally { await cerrar(); }
  });

  it('administra categorías: agrega, rechaza repetidas, renombra, ordena y borra', async () => {
    const { p, cerrar } = await abrir();
    try {
      await conectar(p);
      await ir(p, 'ajustes');
      const nombres = () => p.$$eval('#cats .fila > span:first-child', (e) => e.map((x) => x.textContent!));
      const antes = await nombres();
      expect(antes).toEqual([...antes].sort((a, b) => a.localeCompare(b, 'es')));

      await p.click('#nueva-categoria');
      await p.type('#hoja-categoria input', 'ocio');
      await p.$eval('#hoja-categoria .boton:not(.secundario)', (b) => (b as HTMLElement).click());
      expect(await texto(p, '#hoja-categoria .error')).toContain('Ya existe');

      await p.$eval('#hoja-categoria input', (i) => { (i as HTMLInputElement).value = ''; });
      await p.type('#hoja-categoria input', 'Mascotas');
      await p.keyboard.press('Enter');
      expect(await nombres()).toContain('Mascotas');

      await tocar(p, '#cats', 'Mascotas');
      await p.$eval('#hoja-categoria input', (i) => { (i as HTMLInputElement).value = 'Animales'; });
      await p.keyboard.press('Enter');
      const despues = await nombres();
      expect(despues).toContain('Animales');
      expect(despues).not.toContain('Mascotas');
      expect(despues).toEqual([...despues].sort((a, b) => a.localeCompare(b, 'es')));

      await tocar(p, '#cats', 'Animales');
      await p.$eval('#hoja-categoria button.peligro', (b) => (b as HTMLElement).click());
      expect(await nombres()).toContain('Animales');
      await p.$eval('#hoja-categoria button.peligro', (b) => (b as HTMLElement).click());
      expect(await nombres()).not.toContain('Animales');
    } finally { await cerrar(); }
  });

  it('los gráficos coinciden con los movimientos y cambian de período', async () => {
    const { p, cerrar } = await abrir();
    try {
      await conectar(p);
      await ir(p, 'graf');
      expect((await texto(p, '#total-graf')).length).toBeGreaterThan(0);
      expect(await p.$$eval('#grafico-tiempo path.barra', (b) => b.length)).toBeGreaterThan(0);
      await p.click('#periodos [data-periodo="anio"]');
      expect(await p.$$eval('#grafico-tiempo text', (t) => t.length)).toBeGreaterThan(10);
      await p.click('#periodos [data-periodo="semana"]');
      expect(await p.$eval('#siguiente', (b) => (b as HTMLButtonElement).disabled)).toBe(true);
      await p.click('#anterior');
      expect(await p.$eval('#siguiente', (b) => (b as HTMLButtonElement).disabled)).toBe(false);
    } finally { await cerrar(); }
  });

  it('restaura una copia vieja y convierte "neutro" en traspaso', async () => {
    const { p, cerrar } = await abrir();
    const archivo = join(carpeta, 'copia-vieja.json');
    writeFileSync(archivo, JSON.stringify({ app: 'mensualidad', version: 1, movimientos: [{
      id: 'mp:77', fuente: 'mercadopago', fecha: dia(0), monto: 321, devuelto: 0, moneda: 'ARS', estado: 'approved',
      operacion: 'regular_payment', medio: 'account_money', pagador: '111', cobrador: '222', descripcion: 'Dato viejo',
      tipoUsuario: 'neutro' }] }));
    try {
      await p.goto(url);
      await estado(p, 'Cargá tu token');
      await ir(p, 'ajustes');
      const campo = await p.$('#importar');
      await campo!.uploadFile(archivo);
      await estado(p, 'Copia restaurada: 1 movimientos');
      await ir(p, 'movs');
      const filas = await p.$$eval('#lista .mov', (bs) => bs.map((b) => b.textContent!));
      expect(filas).toHaveLength(1);
      expect(filas[0]).toContain('Dato viejo');
      expect(filas[0]).toContain('Traspaso');
    } finally { await cerrar(); }
  });

  it('el resumen: tarjeta, avisos, metas y últimos movimientos; sin presupuesto ni categorías', async () => {
    const { p, problemas, cerrar } = await abrir([CENA]);
    try {
      await conectar(p);
      await ir(p, 'resumen');
      for (const id of ['resumen-presupuesto', 'resumen-categorias']) expect(await p.$(`#${id}`)).toBeNull();
      expect(await visible(p, '#resumen-avisos')).toBe(true);
      expect(await visible(p, '#resumen-pendientes')).toBe(true);
      expect(await visible(p, '#resumen-metas')).toBe(false);
      expect(await p.$$eval('#resumen-ultimos .mov', (e) => e.length)).toBe(6);
      expect(await texto(p, '#resumen-ultimos')).toContain('Supermercado Día');
      await p.$eval('#resumen-ultimos .mov', (b) => (b as HTMLElement).click());
      await p.waitForSelector('#hoja[open]');
      await p.keyboard.press('Escape');
      await cerrada(p, 'hoja');
      await p.click('#resumen-ver-todos');
      expect(await visible(p, '#vista-movs')).toBe(true);

      await ir(p, 'resumen');
      const coherente = () => p.$eval('#resumen-avisos', (a) => (a as HTMLElement).hidden === ![...a.children].some((c) => !(c as HTMLElement).hidden));
      expect(await coherente()).toBe(true);
      await ir(p, 'movs');
      await abrirMovimiento(p, 'Cena amigos');
      await editar(p);
      await tocar(p, '#hoja', 'Marcar como deuda');
      await p.type('#hoja-deuda input[type="text"]', 'Ana');
      await p.keyboard.press('Enter');
      await cerrada(p, 'hoja-deuda');
      await p.keyboard.press('Escape');
      await cerrada(p, 'hoja');
      await ir(p, 'resumen');
      expect(await visible(p, '#resumen-deudas')).toBe(true);
      expect(await coherente()).toBe(true);
      expect(problemas).toEqual([]);
    } finally { await cerrar(); }
  });

  it('el resumen muestra lo ahorrado sobre el total de todas las metas, solo si hay metas', async () => {
    const { p, problemas, cerrar } = await abrir();
    try {
      await conectar(p);
      await ir(p, 'metas');
      await p.click('#nueva-meta');
      await llenarMeta(p, 'Viaje', '1000', fechaTexto(30));
      await p.keyboard.press('Enter');
      await cerrada(p, 'hoja-meta');
      await p.click('#nueva-meta');
      await llenarMeta(p, 'Notebook', '3000', fechaTexto(60));
      await p.keyboard.press('Enter');
      await cerrada(p, 'hoja-meta');
      await p.$eval('#metas .meta-pie .boton', (b) => (b as HTMLElement).click());

      await ir(p, 'resumen');
      expect(await visible(p, '#resumen-metas')).toBe(true);
      const montos = await texto(p, '#resumen-metas-montos');
      expect(montos).toMatch(/de \$\s?4\.000$/);
      expect(montos).toMatch(/^\$\s?\d/);
      expect(await texto(p, '#resumen-metas-nota')).toMatch(/^\d+% de 2 metas$/);
      expect(await p.$eval('#resumen-metas-barra .relleno', (r) => parseFloat(r.getAttribute('width')!))).toBeGreaterThan(0);

      await p.click('#resumen-metas-ver');
      expect(await visible(p, '#vista-metas')).toBe(true);
      await ir(p, 'metas');
      for (let i = 0; i < 2; i++) {
        await tocar(p, '#metas', 'Borrar');
        await tocar(p, '#metas', 'Tocá de nuevo');
        await new Promise((ok) => setTimeout(ok, 200));
      }
      await ir(p, 'resumen');
      expect(await visible(p, '#resumen-metas')).toBe(false);
      expect(problemas).toEqual([]);
    } finally { await cerrar(); }
  });

  it('movimientos arranca en el período actual y el resto de las divisiones quedan como opciones', async () => {
    const { p, problemas, cerrar } = await abrir();
    try {
      await conectar(p);
      await ir(p, 'movs');
      const filas = () => p.$$eval('#lista .mov', (bs) => bs.length);
      const mes = await filas();
      expect(await texto(p, '#alcance')).toMatch(/^Período actual · \S+ de \d{4}$/);
      expect(await visible(p, '.selector')).toBe(false);
      expect(await texto(p, '#filtros-abrir')).toBe('Filtros');
      expect(await visible(p, '#busqueda-aviso')).toBe(false);

      await p.click('#filtros-abrir');
      const segmentos = await p.$$eval('#hoja-filtros .segmentos:first-of-type button', (bs) => bs.map((b) => [b.textContent, b.getAttribute('aria-pressed')]));
      expect(segmentos).toEqual([['Actual', 'true'], ['Mes', 'false'], ['Fechas', 'false'], ['Todo', 'false']]);
      await tocar(p, '#hoja-filtros', 'Todo');
      await p.waitForFunction((n) => document.querySelectorAll('#lista .mov').length > n, { timeout: 4000 }, mes);
      await tocar(p, '#hoja-filtros', 'Mes');
      await p.waitForFunction((n) => document.querySelectorAll('#lista .mov').length === n, { timeout: 4000 }, mes);
      expect(await visible(p, '.selector')).toBe(true);
      expect(await texto(p, '#filtros-abrir')).toBe('Filtros (1)');
      await tocar(p, '#hoja-filtros', 'Actual');
      await p.waitForFunction(() => !(document.querySelector('.selector') as HTMLElement).offsetParent, { timeout: 4000 });
      expect(await texto(p, '#filtros-abrir')).toBe('Filtros');
      await tocar(p, '#hoja-filtros', 'Listo');
      await cerrada(p, 'hoja-filtros');

      await ir(p, 'ajustes');
      await p.click('#reinicio-mensual');
      await ir(p, 'movs');
      await p.waitForFunction(() => document.getElementById('alcance')!.textContent === 'Período actual · Todo el historial', { timeout: 4000 });
      await p.waitForFunction((n) => document.querySelectorAll('#lista .mov').length > n, { timeout: 4000 }, mes);
      expect(problemas).toEqual([]);
    } finally { await cerrar(); }
  });

  it('gráficos arranca en el período actual, por día, y Semana, Mes y Año siguen como opciones', async () => {
    const { p, problemas, cerrar } = await abrir();
    try {
      await conectar(p);
      await ir(p, 'graf');
      const botones = await p.$$eval('#periodos button', (bs) => bs.map((b) => [b.textContent, b.getAttribute('aria-pressed')]));
      expect(botones).toEqual([['Actual', 'true'], ['Semana', 'false'], ['Mes', 'false'], ['Año', 'false']]);
      expect(await p.$eval('#anterior', (b) => (b as HTMLButtonElement).disabled)).toBe(false);
      expect(await p.$eval('#siguiente', (b) => (b as HTMLButtonElement).disabled)).toBe(true);
      expect(await texto(p, '#rotulo')).toMatch(/^\S+ de \d{4}$/);
      const hoy = ahora().getDate();
      expect(await p.$$eval('#grafico-tiempo .barra, #grafico-tiempo rect[fill="transparent"]', (e) => e.length)).toBeGreaterThanOrEqual(hoy);
      expect(await p.$$eval('#grafico-tiempo rect[fill="transparent"]', (e) => e.length)).toBe(hoy);
      const totalActual = await texto(p, '#total-graf');
      const actualRotulo = await texto(p, '#rotulo');

      await p.click('#periodos [data-periodo="mes"]');
      expect(await visible(p, '#anterior')).toBe(true);
      expect(await texto(p, '#total-graf')).toBe(totalActual);
      await p.click('#periodos [data-periodo="actual"]');
      expect(await texto(p, '#rotulo')).toBe(actualRotulo);

      await ir(p, 'ajustes');
      await p.click('#reinicio-mensual');
      await ir(p, 'graf');
      expect(await texto(p, '#rotulo')).toBe('Todo el historial');
      expect(await p.$eval('#anterior', (b) => (b as HTMLButtonElement).disabled)).toBe(true);
      expect(await p.$$eval('#grafico-tiempo rect[fill="transparent"]', (e) => e.length)).toBeGreaterThan(hoy);
      expect(problemas).toEqual([]);
    } finally { await cerrar(); }
  });

  it('gráficos: en el período actual se puede ir a los anteriores, con botones y deslizando', async () => {
    const { p, problemas, cerrar } = await abrir();
    try {
      await conectar(p);
      await ir(p, 'graf');
      const rotulo = () => texto(p, '#rotulo');
      const actual = await rotulo();
      const deslizar = async (desde: number, hasta: number) => {
        const caja = (await (await p.$('#grafico-tiempo'))!.boundingBox())!;
        const y = caja.y + caja.height / 2;
        const toque = await p.touchscreen.touchStart(caja.x + desde, y);
        for (let i = 1; i <= 5; i++) await toque.move(caja.x + desde + ((hasta - desde) * i) / 5, y);
        await toque.end();
      };
      const cambio = (previo: string) => p.waitForFunction((r) => document.getElementById('rotulo')!.textContent !== r, { timeout: 4000 }, previo);

      await deslizar(100, 300);
      await cambio(actual);
      const anterior = await rotulo();
      expect(anterior).toMatch(/^\S+ de \d{4}$/);
      expect(await p.$eval('#siguiente', (b) => (b as HTMLButtonElement).disabled)).toBe(false);
      const dias = await p.$$eval('#grafico-tiempo rect[fill="transparent"]', (e) => e.length);
      expect(dias).toBeGreaterThanOrEqual(28);
      expect(await visible(p, '#presupuesto-graf-pista')).toBe(false);
      expect(await texto(p, '#total-graf')).toMatch(/^\$/);

      await deslizar(300, 100);
      await p.waitForFunction((r) => document.getElementById('rotulo')!.textContent === r, { timeout: 4000 }, actual);
      await p.click('#anterior');
      await p.waitForFunction((r) => document.getElementById('rotulo')!.textContent === r, { timeout: 4000 }, anterior);
      await p.click('#siguiente');
      await p.waitForFunction((r) => document.getElementById('rotulo')!.textContent === r, { timeout: 4000 }, actual);

      await recargar(p);
      await estado(p, 'Sincronizado');
      await ir(p, 'graf');
      await p.click('#anterior');
      await p.waitForFunction((r) => document.getElementById('rotulo')!.textContent === r, { timeout: 4000 }, anterior);
      expect(problemas).toEqual([]);
    } finally { await cerrar(); }
  });

  it('empezar de cero guarda el período que termina y se puede ver en Gráficos', async () => {
    const { p, problemas, cerrar } = await abrir();
    try {
      await conectar(p);
      await ir(p, 'resumen');
      await p.click('#resumen-reiniciar');
      await tocar(p, '#hoja-conteo', 'Desde ahora');
      await cerrada(p, 'hoja-conteo');
      await ir(p, 'graf');
      expect(await texto(p, '#rotulo')).toMatch(/^Desde el /);
      await p.waitForFunction(() => !(document.getElementById('anterior') as HTMLButtonElement).disabled, { timeout: 4000 });
      await p.click('#anterior');
      await p.waitForFunction(() => /^\S+ de \d{4}$|–/.test(document.getElementById('rotulo')!.textContent!), { timeout: 4000 });
      const cortado = await texto(p, '#rotulo');
      expect(cortado).toMatch(/ – /);
      expect(await texto(p, '#total-graf')).not.toBe('');

      await recargar(p);
      await estado(p, 'Sincronizado');
      await ir(p, 'graf');
      await p.click('#anterior');
      await p.waitForFunction((r) => document.getElementById('rotulo')!.textContent === r, { timeout: 4000 }, cortado);
      expect(problemas).toEqual([]);
    } finally { await cerrar(); }
  });

  const fijarTopeDe = async (p: Page, categoria: string, monto: string) => {
    await ir(p, 'ajustes');
    await tocar(p, '#cats', categoria);
    await p.$eval('#hoja-categoria label input', (i, t) => { (i as HTMLInputElement).value = t; }, monto);
    await p.keyboard.press('Enter');
    await cerrada(p, 'hoja-categoria');
  };
  const topesGuardados = (p: Page) => p.$$eval('#cats small', (s) => s.length);

  it('al empezar de cero pregunta por los topes: se dejan o se sacan, y se puede no volver a preguntar', async () => {
    const { p, problemas, cerrar } = await abrir();
    try {
      await conectar(p);
      await fijarTopeDe(p, 'Ocio', '2000');
      await fijarTopeDe(p, 'Hogar', '3000');
      expect(await topesGuardados(p)).toBe(2);

      await ir(p, 'resumen');
      await p.click('#resumen-reiniciar');
      await tocar(p, '#hoja-conteo', 'Desde ahora');
      await cerrada(p, 'hoja-conteo');
      await p.waitForSelector('#hoja-topes[open]');
      expect(await texto(p, '#hoja-topes')).toContain('Empezaste de cero');
      const filas = await p.$$eval('#hoja-topes .tope-decision', (f) => f.map((x) => x.textContent));
      expect(filas).toHaveLength(2);
      expect(filas[0]).toContain('Hogar');
      expect(filas[0]).toContain('3.000');
      expect(await p.$$eval('#hoja-topes .quedar[aria-pressed="true"]', (b) => b.length)).toBe(2);
      await p.click('#hoja-topes [aria-label="Sacar el tope de Hogar"]');
      expect(await p.$eval('#hoja-topes [aria-label="Sacar el tope de Hogar"]', (b) => b.getAttribute('aria-pressed'))).toBe('true');
      expect(await p.$eval('#hoja-topes [aria-label="Seguir con el tope de Hogar"]', (b) => b.getAttribute('aria-pressed'))).toBe('false');
      await p.click('#hoja-topes .casilla-topes input');
      await tocar(p, '#hoja-topes', 'Listo');
      await cerrada(p, 'hoja-topes');

      await ir(p, 'ajustes');
      expect(await topesGuardados(p)).toBe(1);
      expect(await texto(p, '#cats')).toContain('Ocio');
      expect(await p.$eval('#preguntar-topes', (i) => (i as HTMLInputElement).checked)).toBe(false);

      await recargar(p);
      await estado(p, 'Sincronizado');
      await ir(p, 'resumen');
      await p.click('#resumen-reiniciar');
      await tocar(p, '#hoja-conteo', 'Desde ahora');
      await cerrada(p, 'hoja-conteo');
      await new Promise((ok) => setTimeout(ok, 400));
      expect(await p.$eval('#hoja-topes', (d) => (d as HTMLDialogElement).open)).toBe(false);

      await ir(p, 'ajustes');
      await p.click('#preguntar-topes');
      await ir(p, 'resumen');
      await p.click('#resumen-reiniciar');
      await tocar(p, '#hoja-conteo', 'Desde ahora');
      await p.waitForSelector('#hoja-topes[open]');
      expect(await p.$$eval('#hoja-topes .tope-decision', (f) => f.length)).toBe(1);
      expect(problemas).toEqual([]);
    } finally { await cerrar(); }
  });

  it('empezar a contar desde un movimiento también pregunta, y cerrar la pregunta no toca los topes', async () => {
    const { p, problemas, cerrar } = await abrir();
    try {
      await conectar(p);
      await ir(p, 'ajustes');
      await p.click('#reinicio-mensual');
      await fijarTopeDe(p, 'Ocio', '2000');
      await ir(p, 'movs');
      await p.click('#filtros-abrir');
      await tocar(p, '#hoja-filtros', 'Todo');
      await tocar(p, '#hoja-filtros', 'Listo');
      await cerrada(p, 'hoja-filtros');
      await abrirMovimiento(p, 'Netflix');
      await tocar(p, '#hoja', 'Empezar a contar desde acá');
      await cerrada(p, 'hoja');
      await p.waitForSelector('#hoja-topes[open]');
      await p.keyboard.press('Escape');
      await cerrada(p, 'hoja-topes');
      await ir(p, 'ajustes');
      expect(await topesGuardados(p)).toBe(1);
      expect(await p.$eval('#preguntar-topes', (i) => (i as HTMLInputElement).checked)).toBe(true);
      expect(problemas).toEqual([]);
    } finally { await cerrar(); }
  });

  it('al empezar un mes nuevo pregunta una sola vez por los topes', async () => {
    const { p, problemas, cerrar } = await abrir();
    try {
      await conectar(p);
      await fijarTopeDe(p, 'Ocio', '2000');
      await recargar(p);
      await estado(p, 'Sincronizado');
      await new Promise((ok) => setTimeout(ok, 300));
      expect(await p.$eval('#hoja-topes', (d) => (d as HTMLDialogElement).open)).toBe(false);

      await p.evaluateOnNewDocument(() => {
        const Original = Date;
        const salto = 40 * 86_400_000;
        class Adelantada extends Original {
          constructor(...a: unknown[]) {
            if (a.length === 0) super(Original.now() + salto);
            else super(...(a as [number]));
          }
          static now() { return Original.now() + salto; }
        }
        (window as unknown as { Date: unknown }).Date = Adelantada;
      });
      await recargar(p);
      await p.waitForSelector('#hoja-topes[open]', { timeout: 15_000 });
      expect(await texto(p, '#hoja-topes')).toContain('Empezó un mes nuevo');
      expect(await texto(p, '#hoja-topes')).toContain('Ocio');
      await p.click('#hoja-topes [aria-label="Sacar el tope de Ocio"]');
      await tocar(p, '#hoja-topes', 'Listo');
      await cerrada(p, 'hoja-topes');
      await ir(p, 'ajustes');
      expect(await topesGuardados(p)).toBe(0);

      await recargar(p);
      await estado(p, 'Sincronizado');
      await new Promise((ok) => setTimeout(ok, 400));
      expect(await p.$eval('#hoja-topes', (d) => (d as HTMLDialogElement).open)).toBe(false);
      expect(problemas).toEqual([]);
    } finally { await cerrar(); }
  });

  it('presupuesto: fija topes, avisa al acercarse y al pasarse, y se restaura desde una copia', async () => {
    const { p, problemas, cerrar } = await abrir();
    const fijarTope = async (texto: string) => {
      await tocar(p, '#cats', 'Ocio');
      await p.$eval('#hoja-categoria label input', (i, t) => { (i as HTMLInputElement).value = t; }, texto);
      await p.keyboard.press('Enter');
    };
    const fila = () => p.$eval('#presupuesto-graf li', (li) => ({ clase: li.className, texto: li.textContent ?? '' }));
    try {
      await conectar(p);
      await ir(p, 'graf');
      expect(await visible(p, '#presupuesto-graf')).toBe(false);
      expect(await visible(p, '#presupuesto-graf-titulo')).toBe(false);
      expect(await visible(p, '#presupuesto-graf-pista')).toBe(true);
      await p.click('#presupuesto-graf-pista');
      expect(await visible(p, '#vista-ajustes')).toBe(true);
      await ir(p, 'graf');

      await ir(p, 'movs');
      await p.$$eval('#lista .mov', (bs) => (bs.find((b) => b.textContent!.includes('Gimnasio')) as HTMLElement).click());
      await editar(p);
      await tocar(p, '#hoja', 'Ocio');
      await p.keyboard.press('Escape');

      await ir(p, 'ajustes');
      await tocar(p, '#cats', 'Ocio');
      await p.$eval('#hoja-categoria label input', (i) => { (i as HTMLInputElement).value = 'mucho'; });
      await p.keyboard.press('Enter');
      expect(await texto(p, '#hoja-categoria .error')).toContain('monto mayor que cero');
      await p.$eval('#hoja-categoria label input', (i) => { (i as HTMLInputElement).value = '0'; });
      await p.keyboard.press('Enter');
      expect(await texto(p, '#hoja-categoria .error')).toContain('monto mayor que cero');
      await p.$eval('#hoja-categoria button.secundario', (b) => (b as HTMLElement).click());

      await fijarTope('2.000');
      expect(await p.$$eval('#cats small', (s) => s.map((x) => x.textContent))).toEqual([expect.stringContaining('2.000')]);
      await ir(p, 'graf');
      expect(await visible(p, '#presupuesto-graf-pista')).toBe(false);
      expect(await fila()).toMatchObject({ clase: expect.stringContaining('tope-pasado'), texto: expect.stringContaining('Te pasaste') });
      expect((await fila()).texto).toContain(String(GIMNASIO - 2000));
      expect(await texto(p, '#presupuesto-graf')).toContain('Sin categoría');

      await ir(p, 'ajustes');
      await fijarTope('3500');
      await ir(p, 'graf');
      expect(await fila()).toMatchObject({ clase: expect.stringContaining('tope-cerca'), texto: expect.stringContaining('Casi en el tope') });

      await ir(p, 'ajustes');
      await fijarTope('10000');
      await ir(p, 'graf');
      expect(await fila()).toMatchObject({ clase: expect.stringContaining('tope-ok'), texto: expect.stringContaining('Quedan') });

      await recargar(p);
      await estado(p, 'Sincronizado');
      await ir(p, 'graf');
      expect(await fila()).toMatchObject({ clase: expect.stringContaining('tope-ok') });

      await ir(p, 'ajustes');
      await fijarTope('');
      await ir(p, 'graf');
      expect(await visible(p, '#presupuesto-graf-pista')).toBe(true);
      expect(await p.$eval('#presupuesto-graf', (e) => (e as HTMLElement).hidden)).toBe(true);
      expect(problemas).toEqual([]);
    } finally { await cerrar(); }
  });

  it('el presupuesto también se ve en Gráficos, solo en vista mensual y para el mes que se mira', async () => {
    const { p, problemas, cerrar } = await abrir();
    const oculto = () => p.$eval('#presupuesto-graf', (e) => (e as HTMLElement).hidden);
    try {
      await conectar(p);
      await ir(p, 'graf');
      expect(await oculto()).toBe(true);

      await ir(p, 'movs');
      await p.$$eval('#lista .mov', (bs) => (bs.find((b) => b.textContent!.includes('Gimnasio')) as HTMLElement).click());
      await editar(p);
      await tocar(p, '#hoja', 'Ocio');
      await p.keyboard.press('Escape');
      await ir(p, 'ajustes');
      await tocar(p, '#cats', 'Ocio');
      await p.$eval('#hoja-categoria label input', (i) => { (i as HTMLInputElement).value = '2000'; });
      await p.keyboard.press('Enter');

      await ir(p, 'graf');
      expect(await oculto()).toBe(false);
      expect(await texto(p, '#presupuesto-graf')).toContain('Te pasaste');
      expect(await texto(p, '#presupuesto-graf')).toContain('Ocio');

      await p.click('#periodos [data-periodo="anio"]');
      expect(await oculto()).toBe(true);
      await p.click('#periodos [data-periodo="semana"]');
      expect(await oculto()).toBe(true);
      await p.click('#periodos [data-periodo="mes"]');
      expect(await oculto()).toBe(false);

      await p.click('#anterior');
      expect(await oculto()).toBe(false);
      expect(await p.$eval('#presupuesto-graf li', (li) => li.className)).toContain('tope-ok');
      expect(problemas).toEqual([]);
    } finally { await cerrar(); }
  });

  const fechaTexto = (dias: number) => {
    const d = ahora();
    d.setDate(d.getDate() + dias);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const llenarMeta = async (p: Page, nombre: string, monto: string, fin: string, inflacion = '') => {
    await p.type('#hoja-meta label:nth-of-type(1) input', nombre);
    await p.type('#hoja-meta label:nth-of-type(2) input', monto);
    await p.$eval('#hoja-meta input[type="date"]', (i, v) => { (i as HTMLInputElement).value = v; i.dispatchEvent(new Event('input', { bubbles: true })); }, fin);
    if (inflacion) await p.type('#hoja-meta label:nth-of-type(4) input', inflacion);
  };

  it('metas: crea una meta con el calculador, un toque en Aporté la cumple y los aportes se pueden quitar', async () => {
    const { p, problemas, cerrar } = await abrir();
    try {
      await conectar(p);
      await ir(p, 'metas');
      expect(await visible(p, '#metas-vacio')).toBe(true);

      await p.click('#nueva-meta');
      await p.$eval('#hoja-meta form', (f) => (f as HTMLFormElement).requestSubmit());
      expect(await texto(p, '#hoja-meta .error')).toContain('monto');
      await llenarMeta(p, 'Viaje', '1000', fechaTexto(-3));
      expect(await texto(p, '#hoja-meta .calculo')).toContain('Completá');
      await p.keyboard.press('Enter');
      expect(await texto(p, '#hoja-meta .error')).toContain('posterior');

      await p.$eval('#hoja-meta input[type="date"]', (i, v) => { (i as HTMLInputElement).value = v; i.dispatchEvent(new Event('input', { bubbles: true })); }, fechaTexto(1));
      const calculo = await texto(p, '#hoja-meta .calculo');
      expect(calculo).toContain('por día');
      expect(calculo).toContain('por semana');
      expect(calculo).toContain('por mes');
      expect(calculo).toContain('1.000');
      await p.keyboard.press('Enter');

      expect(await visible(p, '#metas-vacio')).toBe(false);
      const tarjeta = () => texto(p, '#metas');
      expect(await tarjeta()).toContain('Viaje');
      expect(await tarjeta()).toContain('Al día');
      expect(await tarjeta()).toContain('falta 1 día');
      expect(await tarjeta()).toContain('Ahorrá $\u00a01.000 por mes');

      expect(await texto(p, '#metas .meta-pie .boton')).toBe('Aporté $\u00a01.000');
      await p.$eval('#metas .meta-pie .boton', (b) => (b as HTMLElement).click());
      expect(await tarjeta()).toContain('Cumplida');
      expect(await tarjeta()).toContain('¡Meta cumplida!');
      expect(await tarjeta()).toContain('$\u00a01.000 de $\u00a01.000');
      expect(await texto(p, '#estado')).toContain('Aporte de $\u00a01.000 registrado en Viaje');
      expect(await p.$$('#metas .meta-pie .boton')).toHaveLength(0);

      await recargar(p);
      await estado(p, 'Sincronizado');
      await ir(p, 'metas');
      expect(await tarjeta()).toContain('Cumplida');

      await tocar(p, '#metas', 'Ver aportes');
      expect(await p.$('#hoja-aporte form')).toBeNull();
      expect(await texto(p, '#hoja-aporte')).toContain('$\u00a01.000');
      await tocar(p, '#hoja-aporte', 'Quitar');
      expect(await texto(p, '#hoja-aporte')).toContain('Todavía no hay aportes');
      await p.$eval('#hoja-aporte .boton.secundario', (b) => (b as HTMLElement).click());
      expect(await tarjeta()).toContain('Al día');
      expect(await tarjeta()).toContain('$\u00a00 de $\u00a01.000');
      expect(problemas).toEqual([]);
    } finally { await cerrar(); }
  });

  const numero = (t: string) => Number(t.replace(/[^\d]/g, ''));

  it('gráficos: ingresos, ambos, lo que sobró, ritmo del mes y listas de mayores gastos y comercios', async () => {
    const { p, problemas, cerrar } = await abrir();
    try {
      await conectar(p);
      await ir(p, 'graf');
      const botones = await p.$$eval('#vistas-graf button', (bs) => bs.map((b) => [b.textContent, b.getAttribute('aria-pressed')]));
      expect(botones).toEqual([['Gastos', 'true'], ['Ingresos', 'false'], ['Ambos', 'false']]);
      expect(await p.$$eval('#grafico-tiempo .barra.ingreso', (b) => b.length)).toBe(0);

      expect(await texto(p, '#neto-total')).toContain('429.273');
      expect(await texto(p, '#neto-nota')).toContain('450.000');
      expect(await p.$eval('#neto-total', (e) => e.className)).toContain('positivo');
      expect(await p.$$eval('#grafico-neto rect.positiva', (r) => r.length)).toBeGreaterThan(0);

      expect(await visible(p, '#ritmo-graf')).toBe(true);
      expect(await texto(p, '#ritmo-promedio')).toMatch(/por día en promedio/);
      expect(await texto(p, '#ritmo-proyeccion')).toContain('A este ritmo cerrás el mes en');
      const diario = numero(await texto(p, '#ritmo-promedio'));
      expect(diario).toBeGreaterThan(0);

      const montos = await p.$$eval('#grandes-graf .mov-monto', (m) => m.map((x) => x.textContent ?? ''));
      expect(montos.length).toBeGreaterThan(1);
      expect(montos.length).toBeLessThanOrEqual(5);
      const valores = montos.map(numero);
      expect(valores).toEqual([...valores].sort((a, b) => b - a));
      await p.$eval('#grandes-graf .mov', (b) => (b as HTMLElement).click());
      await p.waitForSelector('#hoja[open]');
      await p.keyboard.press('Escape');
      await cerrada(p, 'hoja');

      const comercios = await texto(p, '#comercios-graf');
      expect(comercios).toContain('Supermercado Día');
      expect(comercios).toContain('2 veces');

      await p.click('#vistas-graf [data-vista="ingresos"]');
      expect(await texto(p, '#etiqueta-graf')).toBe('Ingresos');
      expect(await texto(p, '#total-graf')).toContain('450.000');
      expect(await p.$$eval('#grafico-tiempo .barra.ingreso', (b) => b.length)).toBeGreaterThan(0);
      expect(await visible(p, '#categorias-graf')).toBe(false);
      expect(await visible(p, '#comercios-graf')).toBe(false);
      expect(await visible(p, '#ritmo-graf')).toBe(false);
      expect(await texto(p, '#grandes-titulo')).toBe('Ingresos más grandes');
      expect(await texto(p, '#grandes-graf')).toContain('450.000');

      await p.click('#vistas-graf [data-vista="ambos"]');
      expect(await texto(p, '#etiqueta-graf')).toBe('Ingresos y gastos');
      expect(await visible(p, '#total-graf')).toBe(false);
      const leyenda = await texto(p, '#leyenda-graf');
      expect(leyenda).toContain('Ingresos');
      expect(leyenda).toContain('Gastos');
      expect(await p.$$eval('#grafico-tiempo .barra.ingreso', (b) => b.length)).toBeGreaterThan(0);
      expect(await p.$$eval('#grafico-tiempo .barra:not(.ingreso)', (b) => b.length)).toBeGreaterThan(0);
      await p.$eval('#grafico-tiempo path.barra.ingreso', (b) => {
        const grupo = b.nextElementSibling as SVGElement;
        grupo.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      });
      expect(await texto(p, '#detalle-barra')).toMatch(/Ingresos .*Gastos/);

      await p.click('#periodos [data-periodo="anio"]');
      expect(await texto(p, '#ritmo-proyeccion')).toContain('cerrás el año');
      expect(await p.$$eval('#grafico-neto rect.positiva, #grafico-neto rect.negativa', (r) => r.length)).toBeGreaterThan(0);
      expect(problemas).toEqual([]);
    } finally { await cerrar(); }
  });

  it('gráficos: tocar una categoría filtra las barras, el ritmo y las listas, y se quita con la ficha', async () => {
    const { p, problemas, cerrar } = await abrir();
    try {
      await conectar(p);
      await ir(p, 'graf');
      const totalAntes = numero(await texto(p, '#total-graf'));
      expect(await visible(p, '#filtro-cat')).toBe(false);

      const nombre = await p.$eval('#categorias-graf .fila-cat-boton span', (e) => e.textContent ?? '');
      await p.click('#categorias-graf .fila-cat-boton');
      expect(await visible(p, '#filtro-cat')).toBe(true);
      expect(await texto(p, '#filtro-cat')).toBe(`Solo ${nombre} ✕`);
      const filtrado = numero(await texto(p, '#total-graf'));
      expect(filtrado).toBeGreaterThan(0);
      expect(filtrado).toBeLessThanOrEqual(totalAntes);
      expect(await p.$eval('#categorias-graf .fila-cat-boton', (b) => b.getAttribute('aria-pressed'))).toBe('true');
      expect(await p.$$eval('#categorias-graf .fila-cat-boton', (b) => b.length)).toBeGreaterThan(0);
      const diarioFiltrado = numero(await texto(p, '#ritmo-promedio'));
      expect(diarioFiltrado).toBeGreaterThan(0);
      expect(await texto(p, '#neto-nota')).toContain('450.000');

      await p.click('#vistas-graf [data-vista="ingresos"]');
      expect(await visible(p, '#filtro-cat')).toBe(false);
      await p.click('#vistas-graf [data-vista="gastos"]');
      expect(numero(await texto(p, '#total-graf'))).toBe(totalAntes);

      await p.click('#categorias-graf .fila-cat-boton');
      expect(await visible(p, '#filtro-cat')).toBe(true);
      await p.click('#filtro-cat');
      expect(await visible(p, '#filtro-cat')).toBe(false);
      expect(numero(await texto(p, '#total-graf'))).toBe(totalAntes);
      expect(problemas).toEqual([]);
    } finally { await cerrar(); }
  });

  const crearAhorro = async (p: Page, nombre: string, monto: string, frecuencia: string) => {
    await p.click('#nuevo-ahorro');
    await p.type('#hoja-ahorro input[type="text"]', nombre);
    await p.$eval('#hoja-ahorro label:nth-of-type(2) input', (i, t) => { (i as HTMLInputElement).value = t; }, monto);
    await tocar(p, '#hoja-ahorro', frecuencia);
    await p.keyboard.press('Enter');
    await cerrada(p, 'hoja-ahorro');
  };

  it('ahorro periódico: se crea, se marca «Ya ahorré», se deshace, se edita y se borra con doble toque', async () => {
    const { p, problemas, cerrar } = await abrir();
    try {
      await conectar(p);
      await ir(p, 'metas');
      expect(await visible(p, '#ahorros-vacio')).toBe(true);

      await p.click('#nuevo-ahorro');
      await p.$eval('#hoja-ahorro form', (f) => (f as HTMLFormElement).requestSubmit());
      expect(await texto(p, '#hoja-ahorro .error')).toContain('monto');
      await p.keyboard.press('Escape');
      await cerrada(p, 'hoja-ahorro');

      await crearAhorro(p, 'Fondo', '5000', 'Día');
      expect(await visible(p, '#ahorros-vacio')).toBe(false);
      let tarjeta = await texto(p, '#ahorros');
      expect(tarjeta).toContain('Fondo');
      expect(tarjeta).toContain('Falta este período');
      expect(tarjeta).toContain('por día');
      expect(tarjeta).toContain('Te faltan');
      expect(tarjeta).not.toContain('Deshacer');

      await tocar(p, '#ahorros', 'Ya ahorré');
      await p.waitForFunction(() => document.getElementById('ahorros')!.textContent!.includes('Al día'));
      tarjeta = await texto(p, '#ahorros');
      expect(tarjeta).toContain('5.000 ahorrados de');
      expect(tarjeta).toContain('Deshacer el último');

      await tocar(p, '#ahorros', 'Ya ahorré');
      await p.waitForFunction(() => document.getElementById('ahorros')!.textContent!.includes('adelantado'));

      await recargar(p);
      await estado(p, 'Sincronizado');
      await ir(p, 'metas');
      expect(await visible(p, '#ahorros')).toBe(true);
      expect(await texto(p, '#ahorros')).toContain('adelantado');

      await tocar(p, '#ahorros', 'Deshacer el último');
      await tocar(p, '#ahorros', 'Deshacer el último');
      await p.waitForFunction(() => document.getElementById('ahorros')!.textContent!.includes('Falta este período'));
      expect(await texto(p, '#ahorros')).not.toContain('Deshacer');

      await tocar(p, '#ahorros', 'Editar');
      await p.$eval('#hoja-ahorro input[type="text"]', (i) => { (i as HTMLInputElement).value = 'Viaje'; });
      await tocar(p, '#hoja-ahorro', 'Semana');
      await p.keyboard.press('Enter');
      await cerrada(p, 'hoja-ahorro');
      tarjeta = await texto(p, '#ahorros');
      expect(tarjeta).toContain('Viaje');
      expect(tarjeta).toContain('por semana');

      await tocar(p, '#ahorros', 'Borrar');
      expect(await texto(p, '#ahorros')).toContain('Tocá de nuevo');
      await tocar(p, '#ahorros', 'Tocá de nuevo');
      await p.waitForFunction(() => !document.getElementById('ahorros-vacio')!.hidden);
      expect(await texto(p, '#ahorros')).toBe('');
      expect(problemas).toEqual([]);
    } finally { await cerrar(); }
  });

  it('ahorro periódico: lo que no se ahorró se arrastra a los días siguientes', async () => {
    const { p, problemas, cerrar } = await abrir();
    try {
      await conectar(p);
      await ir(p, 'metas');
      await crearAhorro(p, 'Fondo', '1000', 'Día');
      await tocar(p, '#ahorros', 'Ya ahorré');
      await p.waitForFunction(() => document.getElementById('ahorros')!.textContent!.includes('Al día'));

      await p.evaluateOnNewDocument(() => {
        const Original = Date;
        const salto = 2 * 86_400_000;
        class Adelantada extends Original {
          constructor(...a: unknown[]) {
            if (a.length === 0) super(Original.now() + salto);
            else super(...(a as [number]));
          }
          static now() { return Original.now() + salto; }
        }
        (window as unknown as { Date: unknown }).Date = Adelantada;
      });
      await recargar(p);
      await estado(p, 'Sincronizado');
      await ir(p, 'metas');
      await p.waitForFunction(() => document.getElementById('ahorros')!.textContent!.includes('Atrasado'));
      expect(await visible(p, '#ahorros')).toBe(true);
      const tarjeta = await texto(p, '#ahorros');
      expect(tarjeta).toContain('Te faltan');
      expect(tarjeta).toContain('2 veces');
      expect(tarjeta).toContain('1.000 ahorrados de');
      expect(problemas).toEqual([]);
    } finally { await cerrar(); }
  });

  it('metas: cada toque en Aporté suma exactamente lo que correspondía ahorrar por período', async () => {
    const { p, cerrar } = await abrir();
    try {
      await conectar(p);
      await ir(p, 'metas');
      await p.click('#nueva-meta');
      await llenarMeta(p, 'Gimnasio', '1000', fechaTexto(4));
      await p.$$eval('#hoja-meta .segmentos button', (b) => (b[0] as HTMLElement).click());
      await p.keyboard.press('Enter');
      expect(await texto(p, '#metas')).toContain('Ahorrá $\u00a0250 por día');
      expect(await texto(p, '#metas .meta-pie .boton')).toBe('Aporté $\u00a0250');
      await p.$eval('#metas .meta-pie .boton', (b) => (b as HTMLElement).click());
      expect(await texto(p, '#metas')).toContain('$\u00a0250 de $\u00a01.000');
      expect(await texto(p, '#metas')).toContain('Ahorrá $\u00a0188 por día');
      await p.$eval('#metas .meta-pie .boton', (b) => (b as HTMLElement).click());
      expect(await texto(p, '#metas')).toContain('$\u00a0438 de $\u00a01.000');
    } finally { await cerrar(); }
  });

  it('metas: con inflación el objetivo se ajusta, se puede editar y borrar desde la tarjeta con doble toque', async () => {
    const { p, cerrar } = await abrir();
    try {
      await conectar(p);
      await ir(p, 'metas');
      await p.click('#nueva-meta');
      await llenarMeta(p, 'Notebook', '800000', fechaTexto(90), '2,5');
      expect(await texto(p, '#hoja-meta .calculo')).toMatch(/Para llegar a \$\u00a0(8[5-9]\d|9\d\d)\.\d{3}/);
      await p.$$eval('#hoja-meta .segmentos button', (b) => (b[1] as HTMLElement).click());
      expect(await p.$eval('#hoja-meta .cuota-elegida', (e) => e.textContent)).toContain('por semana');
      await p.keyboard.press('Enter');
      expect(await texto(p, '#metas')).toContain('Ajustada por una inflación de 2,5% mensual');
      expect(await texto(p, '#metas')).toContain('por semana');

      await tocar(p, '#metas', 'Editar');
      expect(await texto(p, '#hoja-meta h2')).toBe('Editar meta');
      expect(await p.$eval('#hoja-meta label:nth-of-type(1) input', (i) => (i as HTMLInputElement).value)).toBe('Notebook');
      await p.$eval('#hoja-meta label:nth-of-type(1) input', (i) => { (i as HTMLInputElement).value = 'Notebook nueva'; });
      await p.$eval('#hoja-meta label:nth-of-type(2) input', (i) => { (i as HTMLInputElement).value = '900000'; i.dispatchEvent(new Event('input', { bubbles: true })); });
      await p.keyboard.press('Enter');
      expect(await texto(p, '#metas')).toContain('Notebook nueva');
      expect(await texto(p, '#metas')).not.toContain('860');

      await tocar(p, '#metas', 'Borrar');
      expect(await texto(p, '#metas')).toContain('Tocá de nuevo para borrar');
      expect(await texto(p, '#metas')).toContain('Notebook nueva');
      await tocar(p, '#metas', 'Tocá de nuevo');
      expect(await visible(p, '#metas-vacio')).toBe(true);
      expect(await texto(p, '#estado')).toContain('Meta Notebook nueva borrada');
    } finally { await cerrar(); }
  });

  it('metas: una meta vencida se restaura desde una copia y se reactiva al extender el plazo', async () => {
    const { p, cerrar } = await abrir();
    const archivo = join(carpeta, 'copia-con-metas.json');
    writeFileSync(archivo, JSON.stringify({
      app: 'mensualidad', version: 4, movimientos: [],
      metas: [{ id: 'mv', nombre: 'Curso', centavos: 50000, inicio: '2026-01-01', fin: '2026-06-01', frecuencia: 'mes', inflacion: null }],
      aportes: [{ id: 'av', meta: 'mv', fecha: '2026-02-01', centavos: 10000 }],
    }));
    try {
      await p.goto(url);
      await estado(p, 'Cargá tu token');
      await ir(p, 'ajustes');
      await (await p.$('#importar'))!.uploadFile(archivo);
      await estado(p, 'Copia restaurada');
      await ir(p, 'metas');
      const tarjeta = () => texto(p, '#metas');
      expect(await tarjeta()).toContain('Vencida');
      expect(await tarjeta()).toContain('Venció el');
      expect(await tarjeta()).toContain('Editala');
      expect(await p.$$('#metas .meta-pie .boton')).toHaveLength(0);

      await p.$eval('#metas .meta-nombre', (b) => (b as HTMLElement).click());
      await p.$eval('#hoja-meta input[type="date"]', (i, v) => { (i as HTMLInputElement).value = v; i.dispatchEvent(new Event('input', { bubbles: true })); }, fechaTexto(60));
      expect(await texto(p, '#hoja-meta .calculo')).toContain('por mes');
      await p.keyboard.press('Enter');
      expect(await tarjeta()).not.toContain('Vencida');
      expect(await tarjeta()).toContain('Atrasada');
      expect(await p.$$('#metas .meta-pie .boton')).toHaveLength(1);

      await p.$eval('#metas .meta-nombre', (b) => (b as HTMLElement).click());
      await p.$eval('#hoja-meta button.peligro', (b) => (b as HTMLElement).click());
      expect(await visible(p, '#hoja-meta')).toBe(true);
      expect(await texto(p, '#hoja-meta button.peligro')).toContain('Tocá de nuevo');
      await p.$eval('#hoja-meta button.peligro', (b) => (b as HTMLElement).click());
      expect(await visible(p, '#metas-vacio')).toBe(true);
    } finally { await cerrar(); }
  });

  const RESERVA = pago(15, 0, { description: 'Reserva viaje', operation_type: 'account_fund', payer_id: 111, collector_id: 111, transaction_amount: 1000 });
  const crearMetaViaje = async (p: Page, monto: string) => {
    await ir(p, 'metas');
    await p.click('#nueva-meta');
    await llenarMeta(p, 'Viaje', monto, fechaTexto(1));
    await p.keyboard.press('Enter');
  };
  const abrirMovimiento = async (p: Page, rotulo: string) => {
    await p.waitForFunction((t) => [...document.querySelectorAll('#lista .mov')].some((b) => b.textContent!.includes(t)), {}, rotulo);
    await p.$$eval('#lista .mov', (bs, t) => (bs.find((b) => b.textContent!.includes(t)) as HTMLElement).click(), rotulo);
  };

  const editar = (p: Page) => tocar(p, '#hoja', 'Editar');

  it('el detalle se abre en solo lectura y los controles aparecen al tocar Editar', async () => {
    const { p, problemas, cerrar } = await abrir();
    try {
      await conectar(p);
      await ir(p, 'movs');
      await abrirMovimiento(p, 'Netflix');
      expect(await texto(p, '#hoja')).toContain('Sin categoría');
      expect(await p.$$eval('#hoja .ficha, #hoja .segmentos', (e) => e.length)).toBe(0);
      await editar(p);
      expect(await p.$$eval('#hoja .ficha', (e) => e.length)).toBeGreaterThan(5);
      await tocar(p, '#hoja', 'Suscripciones');
      await tocar(p, '#hoja', 'Listo');
      expect(await p.$$eval('#hoja .ficha', (e) => e.length)).toBe(0);
      expect(await texto(p, '#hoja')).toContain('Suscripciones');
      expect(await visible(p, '#hoja')).toBe(true);
      await tocar(p, '#hoja', 'Cerrar');
      expect(await visible(p, '#hoja')).toBe(false);
      await abrirMovimiento(p, 'Netflix');
      expect(await p.$$eval('#hoja .ficha', (e) => e.length)).toBe(0);
      expect(problemas).toEqual([]);
    } finally { await cerrar(); }
  });

  const CENA = pago(16, 2, { description: 'Cena amigos', transaction_amount: 1000 });
  const marcarDeuda = async (p: Page, quien: string, lado = 'Yo debo') => {
    await abrirMovimiento(p, 'Cena amigos');
    await editar(p);
    await tocar(p, '#hoja', 'Marcar como deuda');
    await tocar(p, '#hoja-deuda', lado);
    await p.type('#hoja-deuda input[type="text"]', quien);
    await p.keyboard.press('Enter');
    await cerrada(p, 'hoja-deuda');
  };

  it('deudas: se marca un gasto como deuda, se ve en el resumen y se devuelve en partes y entera', async () => {
    const { p, problemas, cerrar } = await abrir([CENA]);
    try {
      await conectar(p);
      await ir(p, 'resumen');
      expect(await visible(p, '#resumen-deudas')).toBe(false);
      await ir(p, 'movs');
      await abrirMovimiento(p, 'Cena amigos');
      expect(await texto(p, '#hoja')).not.toContain('Deuda');
      await editar(p);
      await tocar(p, '#hoja', 'Marcar como deuda');
      await p.focus('#hoja-deuda input[type="text"]');
      await p.keyboard.press('Enter');
      expect(await texto(p, '#hoja-deuda .error')).toContain('nombre de la persona');
      await p.type('#hoja-deuda input[type="text"]', 'Ana');
      await p.keyboard.press('Enter');
      await cerrada(p, 'hoja-deuda');
      expect(await texto(p, '#estado')).toContain('Deuda guardada');
      expect(await texto(p, '#hoja')).toContain('Le debés');
      await tocar(p, '#hoja', 'Listo');
      expect(await texto(p, '#hoja')).toContain('Ana');
      await p.keyboard.press('Escape');
      await cerrada(p, 'hoja');

      await recargar(p);
      await estado(p, 'Sincronizado');
      await ir(p, 'resumen');
      expect(await texto(p, '#resumen-deudas-texto')).toMatch(/^Debés \$\s?1\.000$/);
      await p.click('#resumen-deudas-ver');
      expect(await texto(p, '#hoja-deudas')).toContain('Ana');
      await tocar(p, '#hoja-deudas', 'Ana');
      await tocar(p, '#hoja-deudas', 'Devuelta parcial');
      await p.type('#hoja-deudas form input', '400');
      await p.keyboard.press('Enter');
      expect(await texto(p, '#hoja-deudas')).toContain('Debés $\u00a0600 de $\u00a01.000');
      expect(await texto(p, '#hoja-deudas')).toContain('Devolviste');
      await tocar(p, '#hoja-deudas', 'Devuelta parcial');
      await p.type('#hoja-deudas form input', '9999');
      await p.keyboard.press('Enter');
      expect(await texto(p, '#hoja-deudas .error')).toContain('más de lo que falta');
      await tocar(p, '#hoja-deudas', 'Devuelta entera');
      expect(await texto(p, '#hoja-deudas')).toContain('No hay deudas pendientes');
      await p.keyboard.press('Escape');
      expect(await visible(p, '#resumen-deudas')).toBe(false);
      expect(problemas).toEqual([]);
    } finally { await cerrar(); }
  });

  it('deudas: un traspaso parecido a lo que debés se sugiere, y se puede aceptar o rechazar', async () => {
    const { p, problemas, cerrar } = await abrir([CENA, RESERVA]);
    try {
      await conectar(p);
      await ir(p, 'movs');
      await marcarDeuda(p, 'Ana');
      await p.keyboard.press('Escape');
      await ir(p, 'resumen');
      expect(await texto(p, '#resumen-devoluciones-texto')).toContain('1 traspaso parece una devolución');
      await p.click('#resumen-devoluciones-ver');
      expect(await texto(p, '#hoja-deudas')).toContain('Posibles devoluciones');
      expect(await texto(p, '#hoja-deudas')).toContain('Reserva viaje');
      await tocar(p, '#hoja-deudas', 'No lo es');
      expect(await texto(p, '#hoja-deudas')).not.toContain('Posibles devoluciones');
      await p.keyboard.press('Escape');
      expect(await visible(p, '#resumen-devoluciones')).toBe(false);
      expect(await visible(p, '#resumen-deudas')).toBe(true);
      expect(problemas).toEqual([]);
    } finally { await cerrar(); }
  });

  it('deudas: al aceptar la sugerencia la deuda queda saldada con ese movimiento', async () => {
    const { p, cerrar } = await abrir([CENA, RESERVA]);
    try {
      await conectar(p);
      await ir(p, 'movs');
      await marcarDeuda(p, 'Ana', 'Me deben');
      await p.keyboard.press('Escape');
      await ir(p, 'resumen');
      await p.click('#resumen-devoluciones-ver');
      await tocar(p, '#hoja-deudas', 'Es una devolución');
      expect(await texto(p, '#hoja-deudas')).toContain('No hay deudas pendientes');
      await p.keyboard.press('Escape');
      expect(await visible(p, '#resumen-deudas')).toBe(false);
      await ir(p, 'movs');
      await abrirMovimiento(p, 'Cena amigos');
      expect(await texto(p, '#hoja')).toContain('Cobrada a Ana');
    } finally { await cerrar(); }
  });

  it('eliminar: se confirma con un segundo toque, desaparece y la sincronización no lo trae de vuelta', async () => {
    const { p, problemas, cerrar } = await abrir();
    try {
      await conectar(p);
      await ir(p, 'movs');
      const hay = () => p.$$eval('#lista .mov', (bs) => bs.some((b) => b.textContent!.includes('Gimnasio')));
      expect(await hay()).toBe(true);
      await abrirMovimiento(p, 'Gimnasio');
      expect(await texto(p, '#hoja')).not.toContain('Eliminar');
      await editar(p);
      await tocar(p, '#hoja', 'Eliminar movimiento');
      expect(await visible(p, '#hoja')).toBe(true);
      expect(await hay()).toBe(true);
      await tocar(p, '#hoja', 'Tocá de nuevo');
      await cerrada(p, 'hoja');
      expect(await texto(p, '#estado')).toContain('Movimiento eliminado');
      expect(await hay()).toBe(false);

      await p.click('#sincronizar');
      await estado(p, 'Sincronizado');
      expect(await hay()).toBe(false);
      await recargar(p);
      await estado(p, 'Sincronizado');
      await ir(p, 'movs');
      expect(await hay()).toBe(false);
      expect(problemas).toEqual([]);
    } finally { await cerrar(); }
  });

  const eliminarGimnasio = async (p: Page) => {
    await ir(p, 'movs');
    await abrirMovimiento(p, 'Gimnasio');
    await editar(p);
    await tocar(p, '#hoja', 'Eliminar movimiento');
    await tocar(p, '#hoja', 'Tocá de nuevo');
    await cerrada(p, 'hoja');
  };
  const hayGimnasio = (p: Page) => p.$$eval('#lista .mov', (bs) => bs.some((b) => b.textContent!.includes('Gimnasio')));

  it('eliminar: el aviso ofrece Deshacer y el movimiento vuelve con todo', async () => {
    const { p, problemas, cerrar } = await abrir();
    try {
      await conectar(p);
      expect(await visible(p, '#estado-accion')).toBe(false);
      await eliminarGimnasio(p);
      expect(await hayGimnasio(p)).toBe(false);
      expect(await visible(p, '#estado-accion')).toBe(true);
      expect(await texto(p, '#estado-accion')).toBe('Deshacer');
      await p.click('#estado-accion');
      await p.waitForFunction(() => document.getElementById('estado')!.textContent!.includes('restaurado'));
      expect(await visible(p, '#estado-accion')).toBe(false);
      expect(await hayGimnasio(p)).toBe(true);

      await p.click('#sincronizar');
      await estado(p, 'Sincronizado');
      expect(await hayGimnasio(p)).toBe(true);
      await ir(p, 'ajustes');
      expect(await visible(p, '#papelera-vacio')).toBe(true);
      expect(problemas).toEqual([]);
    } finally { await cerrar(); }
  });

  it('eliminar: queda en «Eliminados recientemente» de Ajustes y se restaura desde ahí, también después de recargar', async () => {
    const { p, problemas, cerrar } = await abrir();
    try {
      await conectar(p);
      await ir(p, 'ajustes');
      expect(await visible(p, '#papelera-vacio')).toBe(true);
      expect(await texto(p, '#papelera-vacio')).toContain('30 días');

      await eliminarGimnasio(p);
      await recargar(p);
      await estado(p, 'Sincronizado');
      await ir(p, 'movs');
      expect(await hayGimnasio(p)).toBe(false);

      await ir(p, 'ajustes');
      await p.$eval('#seccion-papelera', (d) => { (d as HTMLDetailsElement).open = true; });
      expect(await visible(p, '#papelera-vacio')).toBe(false);
      const fila = await texto(p, '#papelera');
      expect(fila).toContain('Gimnasio');
      expect(fila).toContain('2.918');
      expect(fila).toContain('se borra en 30 días');

      await tocar(p, '#papelera', 'Restaurar');
      await p.waitForFunction(() => !document.getElementById('papelera-vacio')!.hidden);
      expect(await texto(p, '#estado')).toContain('restaurado');
      await ir(p, 'movs');
      expect(await hayGimnasio(p)).toBe(true);
      expect(problemas).toEqual([]);
    } finally { await cerrar(); }
  });

  it('eliminar: los borrados antes de la papelera, o vencidos, se recuperan desde Mercado Pago', async () => {
    const { p, problemas, cerrar } = await abrir();
    try {
      await conectar(p);
      await ir(p, 'ajustes');
      expect(await visible(p, '#papelera-antiguos')).toBe(false);

      await eliminarGimnasio(p);
      await p.evaluateOnNewDocument(() => {
        const Original = Date;
        const salto = 35 * 86_400_000;
        class Adelantada extends Original {
          constructor(...a: unknown[]) {
            if (a.length === 0) super(Original.now() + salto);
            else super(...(a as [number]));
          }
          static now() { return Original.now() + salto; }
        }
        (window as unknown as { Date: unknown }).Date = Adelantada;
      });
      await recargar(p);
      await estado(p, 'Sincronizado');
      await ir(p, 'ajustes');
      expect(await visible(p, '#papelera')).toBe(false);
      expect(await visible(p, '#papelera-antiguos')).toBe(true);
      expect(await texto(p, '#recuperar-antiguos')).toBe('Recuperar 1 eliminados anteriores');
      expect(await texto(p, '#papelera-antiguos')).toContain('Mercado Pago');

      const buscar = async () => {
        await ir(p, 'movs');
        await p.$eval('#buscar', (i) => { (i as HTMLInputElement).value = 'Gimnasio'; i.dispatchEvent(new Event('input', { bubbles: true })); });
        await new Promise((ok) => setTimeout(ok, 300));
        return hayGimnasio(p);
      };
      expect(await buscar()).toBe(false);

      await ir(p, 'ajustes');
      await p.$eval('#seccion-papelera', (d) => { (d as HTMLDetailsElement).open = true; });
      await p.click('#recuperar-antiguos');
      await p.waitForFunction(() => document.getElementById('estado')!.textContent!.includes('Volvieron'));
      expect(await texto(p, '#estado')).toContain('Volvieron 1 de 1');
      expect(await visible(p, '#papelera-antiguos')).toBe(false);
      expect(await buscar()).toBe(true);
      expect(problemas).toEqual([]);
    } finally { await cerrar(); }
  });

  it('una carga de saldo «Bank Transfer» suma a Ingresos, se puede apagar en Ajustes y lo manual manda', async () => {
    const carga = pago(20, 2, { description: 'Bank Transfer', operation_type: 'account_fund', payer_id: 111, collector_id: 111, transaction_amount: 100000 });
    const { p, problemas, cerrar } = await abrir([carga]);
    try {
      await conectar(p);
      await ir(p, 'resumen');
      expect(await texto(p, '#resumen-ingresos')).toContain('550.000');

      await ir(p, 'movs');
      await abrirMovimiento(p, 'Bank Transfer');
      expect(await texto(p, '#hoja')).toContain('Ingreso');
      await p.keyboard.press('Escape');
      await cerrada(p, 'hoja');

      await ir(p, 'ajustes');
      expect(await p.$eval('#cargas-ingreso', (i) => (i as HTMLInputElement).checked)).toBe(true);
      await p.click('#cargas-ingreso');
      await p.waitForFunction(() => document.getElementById('resumen-ingresos')!.textContent!.includes('450.000'));
      await ir(p, 'movs');
      await abrirMovimiento(p, 'Bank Transfer');
      expect(await texto(p, '#hoja')).toContain('Traspaso');
      await p.keyboard.press('Escape');
      await cerrada(p, 'hoja');

      await recargar(p);
      await estado(p, 'Sincronizado');
      await ir(p, 'ajustes');
      expect(await p.$eval('#cargas-ingreso', (i) => (i as HTMLInputElement).checked)).toBe(false);
      await p.click('#cargas-ingreso');
      await p.waitForFunction(() => document.getElementById('resumen-ingresos')!.textContent!.includes('550.000'));
      expect(problemas).toEqual([]);
    } finally { await cerrar(); }
  });

  it('conteo: Empezar de cero pone el Resumen en cero desde ahora, o desde un movimiento, y se puede volver', async () => {
    const { p, problemas, cerrar } = await abrir();
    try {
      await conectar(p);
      await ir(p, 'resumen');
      const gastos = () => texto(p, '#resumen-gastos');
      const antes = await gastos();
      expect(antes).not.toMatch(/^\$\s?0$/);
      await p.click('#resumen-reiniciar');
      expect(await texto(p, '#hoja-conteo')).toContain('No se borra ningún movimiento');
      await tocar(p, '#hoja-conteo', 'Desde ahora');
      await cerrada(p, 'hoja-conteo');
      expect(await gastos()).toMatch(/^\$\s?(0|4\.329)$/);
      expect(await texto(p, '#resumen-comparacion')).toContain('Contando desde el');
      expect(await texto(p, '#resumen-reiniciar')).toContain('Cambiar el inicio');
      await ir(p, 'movs');
      expect(await texto(p, '#alcance')).toContain('Período actual · Desde el');
      await p.click('#filtros-abrir');
      await tocar(p, '#hoja-filtros', 'Todo');
      await p.waitForFunction(() => document.querySelectorAll('#lista .mov').length > 5, { timeout: 4000 });
      await tocar(p, '#hoja-filtros', 'Listo');
      await cerrada(p, 'hoja-filtros');

      await recargar(p);
      await estado(p, 'Sincronizado');
      await ir(p, 'resumen');
      expect(await gastos()).toMatch(/^\$\s?(0|4\.329)$/);

      await p.click('#resumen-reiniciar');
      await tocar(p, '#hoja-conteo', 'Volver a contar');
      await cerrada(p, 'hoja-conteo');
      expect(await gastos()).toBe(antes);
      expect(await texto(p, '#resumen-comparacion')).not.toContain('Contando desde');

      await p.click('#resumen-reiniciar');
      await p.$$eval('#hoja-conteo .fila-boton', (bs) => (bs[bs.length - 1] as HTMLElement).click());
      await cerrada(p, 'hoja-conteo');
      expect(await texto(p, '#estado')).toContain('desde ese movimiento');
      expect(await texto(p, '#resumen-comparacion')).toContain('Contando desde el');
      expect(problemas).toEqual([]);
    } finally { await cerrar(); }
  });

  it('a mano: se anota un gasto y un ingreso, se cambia, sobrevive a sincronizar y a recargar, y se elimina', async () => {
    const { p, problemas, cerrar } = await abrir();
    try {
      await conectar(p);
      await ir(p, 'movs');
      const fila = (t: string) => p.$$eval('#lista .mov', (bs, x) => bs.find((b) => b.textContent!.includes(x))?.textContent ?? null, t);
      const llenar = async (monto: string, desc: string) => {
        await p.$eval('#hoja-manual input[inputmode=decimal]', (e, v) => { (e as HTMLInputElement).value = v; }, monto);
        await p.$eval('#hoja-manual input[type=text]:not([inputmode])', (e, v) => { (e as HTMLInputElement).value = v; }, desc);
      };

      await p.click('#nuevo-movimiento');
      await tocar(p, '#hoja-manual', 'Guardar');
      expect(await texto(p, '#hoja-manual')).toContain('El monto no es válido');
      await llenar('2.500', '');
      await tocar(p, '#hoja-manual', 'Guardar');
      expect(await texto(p, '#hoja-manual')).toContain('Escribí una descripción');
      await llenar('2.500', 'Kiosco del barrio');
      await tocar(p, '#hoja-manual', 'Ocio');
      await tocar(p, '#hoja-manual', 'Guardar');
      await cerrada(p, 'hoja-manual');
      expect(await texto(p, '#estado')).toContain('Movimiento anotado');
      const creada = (await fila('Kiosco del barrio'))!;
      expect(creada).toContain('2.500');
      expect(creada).toContain('A mano');
      expect(creada).toContain('Ocio');

      await p.click('#nuevo-movimiento');
      await tocar(p, '#hoja-manual', 'Ingreso');
      expect(await visible(p, '#hoja-manual .fichas')).toBe(false);
      await llenar('900', 'Venta de usados');
      await tocar(p, '#hoja-manual', 'Guardar');
      await cerrada(p, 'hoja-manual');
      expect(await fila('Venta de usados')).toContain('+');

      await abrirMovimiento(p, 'Kiosco del barrio');
      expect(await texto(p, '#hoja')).toContain('A mano');
      await editar(p);
      expect(await texto(p, '#hoja')).not.toContain('automático');
      expect(await p.$$eval('#hoja .segmentos button', (bs) => bs.map((b) => b.textContent))).toEqual(['Gasto', 'Ingreso']);
      await tocar(p, '#hoja', 'Cambiar monto');
      await llenar('3.100', 'Kiosco de la esquina');
      await tocar(p, '#hoja-manual', 'Guardar cambios');
      await cerrada(p, 'hoja-manual');
      expect(await texto(p, '#hoja')).toContain('Kiosco de la esquina');
      await p.keyboard.press('Escape');
      await cerrada(p, 'hoja');
      expect(await fila('Kiosco del barrio')).toBeNull();
      expect(await fila('Kiosco de la esquina')).toContain('3.100');

      await p.click('#sincronizar');
      await estado(p, 'Sincronizado');
      expect(await fila('Kiosco de la esquina')).not.toBeNull();
      await recargar(p);
      await estado(p, 'Sincronizado');
      await ir(p, 'movs');
      expect(await fila('Kiosco de la esquina')).toContain('A mano');

      await abrirMovimiento(p, 'Kiosco de la esquina');
      await editar(p);
      await tocar(p, '#hoja', 'Eliminar movimiento');
      await tocar(p, '#hoja', 'Tocá de nuevo');
      await cerrada(p, 'hoja');
      expect(await fila('Kiosco de la esquina')).toBeNull();
      expect(problemas).toEqual([]);
    } finally { await cerrar(); }
  });

  it('buscar y filtrar: por texto, monto, categoría y fechas, con el historial entero si no hay mes elegido', async () => {
    const { p, problemas, cerrar } = await abrir();
    try {
      await conectar(p);
      await ir(p, 'movs');
      await p.waitForFunction(() => document.querySelectorAll('#lista .mov').length > 5, { timeout: 4000 });
      const filas = () => p.$$eval('#lista .mov', (bs) => bs.map((b) => b.textContent!));
      const buscar = async (t: string) => {
        await p.$eval('#buscar', (e, v) => { (e as HTMLInputElement).value = v; e.dispatchEvent(new Event('input', { bubbles: true })); }, t);
      };
      const cuenta = () => texto(p, '#busqueda-cuenta');
      const delMes = (await filas()).length;
      expect(await visible(p, '#busqueda-aviso')).toBe(false);

      await buscar('compra vieja');
      await p.waitForFunction(() => document.querySelectorAll('#lista .mov').length === 1, { timeout: 4000 });
      expect(await cuenta()).toBe('1 movimiento');
      expect(await visible(p, '.selector')).toBe(false);
      expect(await texto(p, '#alcance')).toBe('Todo el historial');

      await buscar('SUPERMERCADO dia');
      await p.waitForFunction(() => document.querySelectorAll('#lista .mov').length > 1, { timeout: 4000 });
      expect((await filas()).every((f) => f.includes('Supermercado'))).toBe(true);
      const monto = (await filas())[0].match(/−\$\s?([\d.]+)/)![1];
      await buscar(monto);
      await p.waitForFunction(() => document.querySelectorAll('#lista .mov').length >= 1, { timeout: 4000 });
      expect((await filas()).every((f) => f.includes(monto))).toBe(true);

      await buscar('zzzz');
      await p.waitForFunction(() => document.querySelectorAll('#lista .mov').length === 0, { timeout: 4000 });
      expect(await texto(p, '#lista')).toContain('Ningún movimiento coincide');

      await p.click('#busqueda-limpiar');
      await p.waitForFunction((n) => document.querySelectorAll('#lista .mov').length === n, { timeout: 4000 }, delMes);
      expect(await visible(p, '.selector')).toBe(false);
      expect(await texto(p, '#alcance')).toContain('Período actual');
      expect(await p.$eval('#buscar', (e) => (e as HTMLInputElement).value)).toBe('');

      await p.click('#filtros-abrir');
      await tocar(p, '#hoja-filtros', 'Sin categoría');
      expect(await texto(p, '#filtros-abrir')).toBe('Filtros (1)');
      expect((await filas()).length).toBeGreaterThan(5);
      await tocar(p, '#hoja-filtros', 'Todas');
      await tocar(p, '#hoja-filtros', 'Fechas');
      const hoy = await p.evaluate(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; });
      await p.$eval('#hoja-filtros input[type=date]', (e, v) => { (e as HTMLInputElement).value = v; e.dispatchEvent(new Event('change', { bubbles: true })); }, hoy);
      await p.waitForFunction((n) => document.querySelectorAll('#lista .mov').length < n, { timeout: 4000 }, delMes);
      expect(await texto(p, '#alcance')).toContain('Desde el');
      expect(await texto(p, '#lista')).toContain('Gimnasio');
      await tocar(p, '#hoja-filtros', 'Todo');
      await p.waitForFunction((n) => document.querySelectorAll('#lista .mov').length > n, { timeout: 4000 }, delMes);
      await tocar(p, '#hoja-filtros', 'Mes');
      await p.waitForFunction((n) => document.querySelectorAll('#lista .mov').length === n, { timeout: 4000 }, delMes);
      expect(await visible(p, '.selector')).toBe(true);
      await tocar(p, '#hoja-filtros', 'Listo');
      await cerrada(p, 'hoja-filtros');
      expect(problemas).toEqual([]);
    } finally { await cerrar(); }
  });

  it('empezar a contar desde un movimiento elegido en Movimientos', async () => {
    const { p, problemas, cerrar } = await abrir();
    try {
      await conectar(p);
      await ir(p, 'ajustes');
      await p.click('#reinicio-mensual');
      await ir(p, 'resumen');
      await p.click('#resumen-reiniciar');
      await tocar(p, '#hoja-conteo', 'Elegir otro movimiento');
      await cerrada(p, 'hoja-conteo');
      expect(await visible(p, '#vista-movs')).toBe(true);
      await abrirMovimiento(p, 'Netflix');
      await tocar(p, '#hoja', 'Empezar a contar desde acá');
      await cerrada(p, 'hoja');
      expect(await texto(p, '#estado')).toContain('desde ese movimiento');
      await ir(p, 'resumen');
      expect(await texto(p, '#resumen-comparacion')).toContain('Contando desde el');
      expect(problemas).toEqual([]);
    } finally { await cerrar(); }
  });

  it('cada movimiento lleva su círculo: inicial en los gastos, flecha en ingresos, y hay estado vacío en Metas', async () => {
    const { p, problemas, cerrar } = await abrir();
    try {
      await conectar(p);
      await ir(p, 'movs');
      await p.waitForFunction(() => document.querySelectorAll('#lista .mov').length > 3);
      const info = await p.$$eval('#lista .mov', (bs) => bs.map((b) => ({
        titulo: b.querySelector('.mov-titulo')!.textContent!,
        icono: b.querySelector('.mov-icono')?.textContent ?? null,
        clase: b.querySelector('.mov-icono')?.className ?? '',
        flecha: !!b.querySelector('.mov-icono svg'),
      })));
      expect(info.every((i) => i.clase.startsWith('mov-icono'))).toBe(true);
      const gimnasio = info.find((i) => i.titulo === 'Gimnasio')!;
      expect(gimnasio.icono).toBe('G');
      expect(gimnasio.clase).toContain('tono-pendiente');
      const sueldo = info.find((i) => i.titulo === 'Sueldo')!;
      expect(sueldo.clase).toContain('tono-ingreso');
      expect(sueldo.flecha).toBe(true);
      expect(await p.$$eval('#lista .mov .mov-sub .pendiente', (e) => e.length)).toBeGreaterThan(0);

      await abrirMovimiento(p, 'Gimnasio');
      await editar(p);
      await tocar(p, '#hoja', 'Ocio');
      await p.keyboard.press('Escape');
      await cerrada(p, 'hoja');
      const conCategoria = await p.$$eval('#lista .mov', (bs) => bs.find((b) => b.textContent!.includes('Gimnasio'))!.querySelector('.mov-icono')!.className);
      expect(conCategoria).toMatch(/tono-[0-7]\b/);

      await ir(p, 'metas');
      expect(await visible(p, '#metas-vacio .vacio-icono')).toBe(true);
      expect(problemas).toEqual([]);
    } finally { await cerrar(); }
  });

  it('un ahorro enorme no desborda ni salta de línea en el Resumen', async () => {
    const { p, problemas, cerrar } = await abrir([pago(99, 1, { description: 'Premio', payer_id: 222, collector_id: 111, operation_type: 'money_transfer', transaction_amount: 98765432123 })]);
    try {
      await conectar(p);
      await ir(p, 'resumen');
      const medida = await p.$eval('#resumen-ahorro', (e) => ({ ancho: e.scrollWidth, visible: e.clientWidth, alto: e.getBoundingClientRect().height, fuente: parseFloat(getComputedStyle(e).fontSize), texto: e.textContent, tamano: (e as HTMLElement).dataset.tamano }));
      expect(medida.tamano).toBe('muy-largo');
      expect(medida.ancho).toBeLessThanOrEqual(medida.visible);
      expect(medida.alto).toBeLessThan(medida.fuente * 1.5);
      expect(problemas).toEqual([]);
    } finally { await cerrar(); }
  });

  it('el tema es siempre el nocturno, aunque el teléfono pida el claro', async () => {
    const { p, problemas, cerrar } = await abrir();
    try {
      await p.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }]);
      await conectar(p);
      await ir(p, 'resumen');
      const colores = await p.evaluate(() => ({
        fondo: getComputedStyle(document.body).backgroundColor,
        texto: getComputedStyle(document.body).color,
        tema: document.querySelector('meta[name="theme-color"]')!.getAttribute('content'),
        boton: getComputedStyle(document.querySelector('#resumen-categorizar')!).backgroundColor,
      }));
      expect(colores.fondo).toBe('rgb(10, 10, 18)');
      expect(colores.texto).toBe('rgb(244, 244, 251)');
      expect(colores.tema).toBe('#0a0a12');
      expect(colores.boton).toBe('rgb(198, 244, 50)');
      expect(problemas).toEqual([]);
    } finally { await cerrar(); }
  });

  it('ajustes: el interruptor de empezar de cero cada mes cambia el Resumen y se recuerda', async () => {
    const { p, problemas, cerrar } = await abrir();
    try {
      await conectar(p);
      await ir(p, 'ajustes');
      const prendido = () => p.$eval('#reinicio-mensual', (e) => (e as HTMLInputElement).checked);
      expect(await prendido()).toBe(true);
      await ir(p, 'resumen');
      const gastosMes = await texto(p, '#resumen-gastos');
      await ir(p, 'ajustes');
      await p.click('#reinicio-mensual');
      expect(await prendido()).toBe(false);
      await ir(p, 'resumen');
      await p.waitForFunction(() => document.querySelector('#resumen-mes')?.textContent === 'Todo el historial');
      expect(await texto(p, '#resumen-comparacion')).toBe('Contando todo el historial');
      expect(await texto(p, '#resumen-gastos')).not.toBe(gastosMes);
      expect(await texto(p, '#resumen-ahorro-rotulo')).toBe('Ahorro acumulado');
      await p.click('#resumen-reiniciar');
      expect(await texto(p, '#hoja-conteo')).toContain('sin vencer');
      await tocar(p, '#hoja-conteo', 'Desde ahora');
      await cerrada(p, 'hoja-conteo');
      expect(await texto(p, '#resumen-mes')).toContain('Desde el');

      await recargar(p);
      await estado(p, 'Sincronizado');
      await ir(p, 'ajustes');
      expect(await prendido()).toBe(false);
      await p.click('#reinicio-mensual');
      await ir(p, 'resumen');
      await p.waitForFunction(() => document.querySelector('#resumen-ahorro-rotulo')?.textContent === 'Ahorro del mes');
      expect(problemas).toEqual([]);
    } finally { await cerrar(); }
  });

  it('ajustes: categorías y reglas vienen plegadas y se despliegan; el + no las despliega', async () => {
    const { p, problemas, cerrar } = await abrir();
    try {
      await conectar(p);
      const abierta = (id: string) => p.$eval(id, (e) => (e as HTMLDetailsElement).open);
      await p.evaluate(() => (document.querySelector('[data-vista="ajustes"]') as HTMLElement).click());
      expect(await abierta('#seccion-categorias')).toBe(false);
      expect(await abierta('#seccion-reglas')).toBe(false);
      await p.click('#nueva-categoria');
      expect(await visible(p, '#hoja-categoria')).toBe(true);
      expect(await abierta('#seccion-categorias')).toBe(false);
      await p.keyboard.press('Escape');
      await cerrada(p, 'hoja-categoria');
      await p.click('#seccion-categorias > summary h2 span');
      expect(await abierta('#seccion-categorias')).toBe(true);
      await p.click('#seccion-reglas > summary');
      expect(await abierta('#seccion-reglas')).toBe(true);
      await p.click('#seccion-categorias > summary h2 span');
      expect(await abierta('#seccion-categorias')).toBe(false);
      expect(problemas).toEqual([]);
    } finally { await cerrar(); }
  });

  it('el mensaje de estado se borra al cambiar de pestaña y solo, pasado un rato', async () => {
    const { p, cerrar } = await abrir();
    try {
      await conectar(p);
      expect(await texto(p, '#estado')).toContain('Sincronizado');
      await ir(p, 'movs');
      expect(await texto(p, '#estado')).toBe('');

      await ir(p, 'metas');
      await crearMetaViaje(p, '1000');
      await tocar(p, '#metas', 'Aporté');
      expect(await texto(p, '#estado')).toContain('Aporte de');
      await p.waitForFunction(() => document.querySelector('#estado')!.textContent === '', { timeout: 12_000 });
    } finally { await cerrar(); }
  });

  it('Ajustes pone Mercado Pago primero, restaura con un botón propio y no muestra "0 gastos"', async () => {
    const { p, problemas, cerrar } = await abrir();
    try {
      await conectar(p);
      await ir(p, 'ajustes');
      const titulos = await p.$$eval('#vista-ajustes h2', (hs) => hs.map((h) => h.textContent!.replace('+', '').trim()));
      expect(titulos).toEqual(['Mercado Pago', 'Seguridad', 'Datos', 'Resumen', 'Categorías', 'Eliminados recientemente', 'Reglas']);
      expect(await p.$eval('#importar', (i) => (i as HTMLInputElement).hidden)).toBe(true);
      const [selector] = await Promise.all([p.waitForFileChooser(), p.click('#restaurar')]);
      await selector.cancel();
      const filas = await p.$$eval('#cats .fila-boton', (bs) => bs.map((b) => b.textContent!));
      expect(filas.length).toBeGreaterThan(0);
      expect(filas.some((f) => f.includes('0 gastos'))).toBe(false);
      expect(problemas).toEqual([]);
    } finally { await cerrar(); }
  });

  it('Resumen junta los avisos en un solo bloque con textos cortos', async () => {
    const { p, cerrar } = await abrir([RESERVA]);
    try {
      await conectar(p);
      await crearMetaViaje(p, '1000');
      await ir(p, 'resumen');
      expect(await p.$$('#resumen-avisos')).toHaveLength(1);
      expect(await p.$$eval('#resumen-avisos .aviso', (a) => a.filter((x) => !(x as HTMLElement).hidden).length)).toBe(2);
      expect(await texto(p, '#resumen-aportes-texto')).toBe('1 traspaso para revisar');
      await p.click('#resumen-revisar');
      await tocar(p, '#hoja-revision', 'No fue un aporte');
      expect(await visible(p, '#resumen-aportes')).toBe(false);
      expect(await visible(p, '#resumen-avisos')).toBe(true);
    } finally { await cerrar(); }
  });

  it('los toques tienen al menos 44 px', async () => {
    const { p, problemas, cerrar } = await abrir();
    try {
      await conectar(p);
      await ir(p, 'movs');
      const alcanza = (selector: string, margen: number) => p.$$eval(selector, (els, m) => els.every((e) => {
        const r = e.getBoundingClientRect();
        if (r.width === 0 || r.left >= window.innerWidth - 28) return true;
        const x = r.left + Math.min(r.width / 2, 20);
        const arriba = document.elementFromPoint(x, r.top - m + 1);
        const abajo = document.elementFromPoint(x, r.bottom + m - 1);
        return Math.max(r.height + 2 * m, 0) >= 44 && !!arriba && !!abajo && (arriba === e || e.contains(arriba)) && (abajo === e || e.contains(abajo));
      }), margen);
      await p.click('#filtros-abrir');
      await tocar(p, '#hoja-filtros', 'Mes');
      await tocar(p, '#hoja-filtros', 'Listo');
      await cerrada(p, 'hoja-filtros');
      const flechas = await p.$$eval('#vista-movs .selector button', (bs) => bs.map((b) => { const r = b.getBoundingClientRect(); return [r.width, r.height]; }));
      for (const [w, h] of flechas) { expect(w).toBeGreaterThanOrEqual(44); expect(h).toBeGreaterThanOrEqual(44); }
      const { width, height } = await p.$eval('#nuevo-movimiento', (b) => b.getBoundingClientRect().toJSON());
      expect(width).toBeGreaterThanOrEqual(44);
      expect(height).toBeGreaterThanOrEqual(44);
      expect(await alcanza('#filtros-abrir', 4)).toBe(true);

      await abrirMovimiento(p, 'Gimnasio');
      await editar(p);
      expect(await alcanza('#hoja .segmentos button', 6)).toBe(true);
      expect(problemas).toEqual([]);
    } finally { await cerrar(); }
  });

  it('no hay zoom: campos de al menos 16 px, doble toque desactivado y la vista fija', async () => {
    const { p, problemas, cerrar } = await abrir();
    try {
      await conectar(p);
      expect(await p.$eval('meta[name="viewport"]', (m) => m.getAttribute('content'))).toMatch(/maximum-scale=1/);
      const chico = () => p.$$eval('dialog input, dialog select, dialog textarea, main input, main select', (es) =>
        es.filter((e) => parseFloat(getComputedStyle(e).fontSize) < 16).map((e) => e.id || e.outerHTML.slice(0, 60)));
      const sinManipulacion = () => p.$$eval('dialog, dialog *, main, main *, svg *', (es) =>
        es.filter((e) => !['manipulation', 'pan-y'].includes(getComputedStyle(e).touchAction)).map((e) => e.tagName));

      await ir(p, 'metas');
      await p.click('#nueva-meta');
      await p.waitForSelector('#hoja-meta[open]');
      expect(await chico()).toEqual([]);
      expect(await sinManipulacion()).toEqual([]);
      await p.$eval('#hoja-meta', (d) => (d as HTMLDialogElement).close());

      await ir(p, 'movs');
      await p.click('#nuevo-movimiento');
      await p.waitForSelector('#hoja-manual[open]');
      expect(await chico()).toEqual([]);
      await p.$eval('#hoja-manual', (d) => (d as HTMLDialogElement).close());

      await p.click('#filtros-abrir');
      await p.waitForSelector('#hoja-filtros[open]');
      expect(await chico()).toEqual([]);
      expect(problemas).toEqual([]);
    } finally { await cerrar(); }
  });

  it('las ventanas se cierran deslizando hacia abajo desde arriba', async () => {
    const { p, problemas, cerrar } = await abrir();
    try {
      await conectar(p);
      await ir(p, 'metas');
      const abierta = async () => {
        await p.click('#nueva-meta');
        await p.waitForSelector('#hoja-meta[open]');
        await new Promise((r) => setTimeout(r, 400));
      };
      const arrastrar = async (desdeY: number, hastaY: number, pasos = 6) => {
        const caja = (await (await p.$('#hoja-meta'))!.boundingBox())!;
        const x = caja.x + caja.width / 2;
        const toque = await p.touchscreen.touchStart(x, caja.y + desdeY);
        for (let i = 1; i <= pasos; i++) await toque.move(x, caja.y + desdeY + ((hastaY - desdeY) * i) / pasos);
        return toque;
      };

      await abierta();
      const corto = await arrastrar(20, 60);
      expect(await p.$eval('#hoja-meta', (d) => (d as HTMLElement).style.transform)).toMatch(/translateY\(\d+(\.\d+)?px\)/);
      await corto.end();
      await p.waitForFunction(() => (document.getElementById('hoja-meta') as HTMLElement).style.transform === '');
      expect(await p.$eval('#hoja-meta', (d) => (d as HTMLDialogElement).open)).toBe(true);

      const largo = await arrastrar(20, 260);
      await largo.end();
      await cerrada(p, 'hoja-meta');
      expect(await p.$eval('#hoja-meta', (d) => (d as HTMLElement).style.transform)).toBe('');

      await abierta();
      const caja2 = (await (await p.$('#hoja-meta'))!.boundingBox())!;
      const lateral = await p.touchscreen.touchStart(caja2.x + 340, caja2.y + 20);
      for (let i = 1; i <= 6; i++) await lateral.move(caja2.x + 340 - i * 50, caja2.y + 20 + i * 4);
      await lateral.end();
      await new Promise((r) => setTimeout(r, 400));
      expect(await p.$eval('#hoja-meta', (d) => (d as HTMLElement).style.transform)).toBe('');
      expect(await p.$eval('#hoja-meta', (d) => (d as HTMLDialogElement).open)).toBe(true);

      await p.setViewport({ width: 390, height: 420 });
      await p.$eval('#hoja-meta', (d) => { d.scrollTop = 60; });
      const enZonaDesplazada = await arrastrar(20, 300);
      await enZonaDesplazada.end();
      await new Promise((r) => setTimeout(r, 400));
      expect(await p.$eval('#hoja-meta', (d) => (d as HTMLDialogElement).open)).toBe(true);
      expect(await p.$eval('#hoja-meta', (d) => (d as HTMLElement).style.transform)).toBe('');

      expect(problemas).toEqual([]);
    } finally { await cerrar(); }
  });

  it('la ventana de filtros también se cierra deslizando hacia abajo', async () => {
    const { p, problemas, cerrar } = await abrir();
    try {
      await conectar(p);
      await ir(p, 'movs');
      await p.click('#filtros-abrir');
      await p.waitForSelector('#hoja-filtros[open]');
      await new Promise((r) => setTimeout(r, 400));
      const caja = (await (await p.$('#hoja-filtros'))!.boundingBox())!;
      const toque = await p.touchscreen.touchStart(caja.x + caja.width / 2, caja.y + 20);
      for (let i = 1; i <= 6; i++) await toque.move(caja.x + caja.width / 2, caja.y + 20 + i * 40);
      await toque.end();
      await cerrada(p, 'hoja-filtros');
      expect(problemas).toEqual([]);
    } finally { await cerrar(); }
  });

  it('los campos de monto ponen los puntos de miles solos: anotar, tope, deuda y pago de deuda', async () => {
    const { p, problemas, cerrar } = await abrir([CENA]);
    const valor = (sel: string) => p.$eval(sel, (i) => (i as HTMLInputElement).value);
    try {
      await conectar(p);
      await ir(p, 'movs');
      await p.click('#nuevo-movimiento');
      await p.waitForSelector('#hoja-manual[open]');
      await p.type('#hoja-manual input[inputmode="decimal"]', '1234567');
      expect(await valor('#hoja-manual input[inputmode="decimal"]')).toBe('1.234.567');
      await p.type('#hoja-manual input[inputmode="decimal"]', ',5');
      expect(await valor('#hoja-manual input[inputmode="decimal"]')).toBe('1.234.567,5');
      await p.$eval('#hoja-manual', (d) => (d as HTMLDialogElement).close());

      await ir(p, 'ajustes');
      await tocar(p, '#cats', 'Ocio');
      await p.type('#hoja-categoria input[inputmode="decimal"]', '25000');
      expect(await valor('#hoja-categoria input[inputmode="decimal"]')).toBe('25.000');
      await p.keyboard.press('Enter');
      await cerrada(p, 'hoja-categoria');
      await tocar(p, '#cats', 'Ocio');
      expect(await valor('#hoja-categoria input[inputmode="decimal"]')).toBe('25.000');
      await p.$eval('#hoja-categoria', (d) => (d as HTMLDialogElement).close());

      await ir(p, 'movs');
      await abrirMovimiento(p, 'Cena amigos');
      await editar(p);
      await tocar(p, '#hoja', 'Marcar como deuda');
      const monto = '#hoja-deuda input[inputmode="decimal"]';
      expect(await valor(monto)).toBe('1.000');
      await p.$eval(monto, (i) => { (i as HTMLInputElement).select(); });
      await p.keyboard.type('4500');
      expect(await valor(monto)).toBe('4.500');
      await p.$eval(monto, (i) => { (i as HTMLInputElement).select(); });
      await p.keyboard.type('600');
      await p.type('#hoja-deuda input[type="text"]', 'Ana');
      await p.keyboard.press('Enter');
      await cerrada(p, 'hoja-deuda');
      await p.keyboard.press('Escape');
      await cerrada(p, 'hoja');

      await ir(p, 'resumen');
      await p.click('#resumen-deudas-ver');
      await tocar(p, '#hoja-deudas', 'Ana');
      await tocar(p, '#hoja-deudas', 'Devuelta parcial');
      await p.type('#hoja-deudas form input', '1500');
      expect(await valor('#hoja-deudas form input')).toBe('1.500');
      expect(problemas).toEqual([]);
    } finally { await cerrar(); }
  });

  it('metas: solo se edita tocando el nombre o Editar, no en cualquier parte de la tarjeta', async () => {
    const { p, problemas, cerrar } = await abrir();
    try {
      await conectar(p);
      await ir(p, 'metas');
      await p.click('#nueva-meta');
      await llenarMeta(p, 'Viaje largo', '50000', fechaTexto(30));
      expect(await p.$eval('#hoja-meta label:nth-of-type(2) input', (i) => (i as HTMLInputElement).value)).toBe('50.000');
      await p.keyboard.press('Enter');
      await cerrada(p, 'hoja-meta');

      const centro = (selector: string) => p.$eval(selector, (e) => { const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
      const abierta = () => p.$eval('#hoja-meta', (d) => (d as HTMLDialogElement).open);
      for (const selector of ['#metas .meta-estado', '#metas .meta-montos', '#metas svg', '#metas .meta-nota', '#metas .meta-cabecera']) {
        const [x, y] = await centro(selector);
        await p.mouse.click(x, y);
        await new Promise((ok) => setTimeout(ok, 200));
        expect(await abierta(), selector).toBe(false);
      }
      const caja = (await (await p.$('#metas li'))!.boundingBox())!;
      await p.mouse.click(caja.x + caja.width - 6, caja.y + 6);
      await new Promise((ok) => setTimeout(ok, 200));
      expect(await abierta()).toBe(false);

      const [nx, ny] = await centro('#metas .meta-nombre');
      await p.mouse.click(nx, ny);
      await p.waitForSelector('#hoja-meta[open]');
      expect(await texto(p, '#hoja-meta h2')).toBe('Editar meta');
      await p.$eval('#hoja-meta', (d) => (d as HTMLDialogElement).close());

      await tocar(p, '#metas', 'Editar');
      await p.waitForSelector('#hoja-meta[open]');
      expect(problemas).toEqual([]);
    } finally { await cerrar(); }
  });

  it('metas: el estado "Al día" va en verde y el botón Aporté es tenue; las acciones miden 44 px', async () => {
    const { p, cerrar } = await abrir();
    try {
      await conectar(p);
      await crearMetaViaje(p, '1000');
      const color = (selector: string, propiedad: string) => p.$eval(selector, (e, prop) => getComputedStyle(e).getPropertyValue(prop), propiedad);
      const verde = await p.evaluate(() => { const t = document.createElement('span'); t.style.color = 'var(--ingreso)'; document.body.append(t); const c = getComputedStyle(t).color; t.remove(); return c; });
      expect(await color('.meta-al_dia .meta-estado', 'color')).toBe(verde);
      const solido = await p.evaluate(() => { const t = document.createElement('span'); t.style.background = 'var(--boton)'; document.body.append(t); const c = getComputedStyle(t).backgroundColor; t.remove(); return c; });
      expect(await color('.meta-pie .boton', 'background-color')).not.toBe(solido);
      const altos = await p.$$eval('.meta-acciones button', (bs) => bs.map((b) => b.getBoundingClientRect().height));
      expect(altos.length).toBe(3);
      for (const h of altos) expect(h).toBeGreaterThanOrEqual(44);
    } finally { await cerrar(); }
  });

  it('pulido: etiquetas de 11 px, aviso del gráfico en gris chico, foco visible y animaciones que respetan "reducir movimiento"', async () => {
    const { p, problemas, cerrar } = await abrir();
    try {
      await conectar(p);
      const px = (selector: string, propiedad: string) => p.$eval(selector, (e, prop) => getComputedStyle(e).getPropertyValue(prop), propiedad);
      expect(await px('#barra button', 'font-size')).toBe('11px');
      await ir(p, 'graf');
      expect(await px('#detalle-barra', 'font-size')).toBe('13px');

      await ir(p, 'movs');
      await p.keyboard.press('Tab');
      const foco = await p.evaluate(() => {
        const e = document.activeElement as HTMLElement;
        const s = getComputedStyle(e);
        return { estilo: s.outlineStyle, ancho: s.outlineWidth };
      });
      expect(foco).toEqual({ estilo: 'solid', ancho: '2px' });

      await abrirMovimiento(p, 'Gimnasio');
      expect(await px('#hoja', 'animation-name')).toBe('subir');
      await p.keyboard.press('Escape');
      await p.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
      await abrirMovimiento(p, 'Gimnasio');
      expect(await px('#hoja', 'animation-name')).toBe('none');
      expect(problemas).toEqual([]);
    } finally { await cerrar(); }
  });

  it('categorizar muestra el avance y el monto de la meta se lee con separador de miles', async () => {
    const { p, cerrar } = await abrir();
    try {
      await conectar(p);
      await ir(p, 'resumen');
      await p.click('#resumen-categorizar');
      const avance = () => p.$eval('#categorizar progress', (e) => [(e as HTMLProgressElement).value, (e as HTMLProgressElement).max]);
      expect(await avance()).toEqual([0, GASTOS_PENDIENTES]);
      await p.$eval('#categorizar .ficha', (b) => (b as HTMLElement).click());
      const [hechos, total] = await avance();
      expect(total).toBe(GASTOS_PENDIENTES);
      expect(hechos).toBeGreaterThanOrEqual(1);
      await p.keyboard.press('Escape');

      await ir(p, 'metas');
      await p.click('#nueva-meta');
      const campoMonto = '#hoja-meta label:nth-of-type(2) input';
      const valor = () => p.$eval(campoMonto, (i) => (i as HTMLInputElement).value);
      expect(await p.$('#hoja-meta .lectura')).toBeNull();
      await p.type(campoMonto, '1250000');
      expect(await valor()).toBe('1.250.000');
      await p.type(campoMonto, '.5');
      expect(await valor()).toBe('1.250.000,5');
      await p.type(campoMonto, '99');
      expect(await valor()).toBe('1.250.000,59');
      await p.$eval(campoMonto, (i) => { (i as HTMLInputElement).value = ''; });
      await p.type(campoMonto, '100000');
      expect(await valor()).toBe('100.000');
      await p.keyboard.press('Backspace');
      expect(await valor()).toBe('10.000');
      await p.keyboard.press('Backspace');
      await p.keyboard.press('Backspace');
      await p.keyboard.press('Backspace');
      expect(await valor()).toBe('10');
      await p.type(campoMonto, 'abc');
      expect(await valor()).toBe('10');
      await p.$eval(campoMonto, (i) => { (i as HTMLInputElement).select(); });
      await p.keyboard.type('250000');
      expect(await valor()).toBe('250.000');
      await p.$eval(campoMonto, (i) => { const x = i as HTMLInputElement; x.setSelectionRange(1, 1); });
      await p.keyboard.type('9');
      expect(await valor()).toBe('2.950.000');
      expect(await p.$eval(campoMonto, (i) => (i as HTMLInputElement).selectionStart)).toBe(3);
    } finally { await cerrar(); }
  });

  const categoriaDe = (p: Page, texto: string) =>
    p.$$eval('#lista .mov', (bs, t) => bs.filter((b) => b.textContent!.includes(t)).map((b) => b.querySelector('.mov-sub')!.textContent!), texto);

  it('reglas: se crean al categorizar, se aplican solas a lo nuevo al sincronizar y no pisan lo elegido a mano', async () => {
    const extras: object[] = [];
    const { p, problemas, cerrar } = await abrir(extras);
    try {
      await conectar(p);
      await ir(p, 'resumen');
      await p.click('#resumen-categorizar');
      expect(await texto(p, '#categorizar')).not.toContain('Recordar');
      await tocar(p, '#categorizar', 'Supermercado');
      await p.keyboard.press('Escape');

      extras.push(pago(20, 0, { description: 'SUPERMERCADO  día ' }), pago(21, 0, { description: 'Café Martínez' }));
      await p.click('#sincronizar');
      await estado(p, '1 gasto categorizado con tus reglas');
      await ir(p, 'movs');
      expect((await categoriaDe(p, 'SUPERMERCADO')).join()).toContain('Supermercado');
      expect((await categoriaDe(p, 'Café Martínez')).join()).toContain('Sin categoría');

      await abrirMovimiento(p, 'SUPERMERCADO');
      await editar(p);
      await tocar(p, '#hoja', 'Ocio');
      await p.keyboard.press('Escape');
      await p.click('#sincronizar');
      await estado(p, 'Sincronizado');
      await ir(p, 'movs');
      expect((await categoriaDe(p, 'SUPERMERCADO')).join()).toContain('Ocio');
      expect(problemas).toEqual([]);
    } finally { await cerrar(); }
  });

  it('reglas: categorizar desde el detalle recuerda la categoría y la aplica a los iguales viejos', async () => {
    const { p, problemas, cerrar } = await abrir();
    try {
      await conectar(p);
      await ir(p, 'movs');
      expect((await categoriaDe(p, 'Supermercado Día')).every((s) => s.includes('Sin categoría'))).toBe(true);
      await abrirMovimiento(p, 'Supermercado Día');
      await editar(p);
      await tocar(p, '#hoja', 'Supermercado');
      await p.keyboard.press('Escape');
      expect((await categoriaDe(p, 'Supermercado Día')).every((s) => s.includes('Supermercado'))).toBe(true);
      await ir(p, 'ajustes');
      expect(await texto(p, '#reglas')).toContain('Supermercado Día');
      expect(problemas).toEqual([]);
    } finally { await cerrar(); }
  });

  it('reglas: después de deshacer no queda ninguna regla', async () => {
    const extras: object[] = [];
    const { p, cerrar } = await abrir(extras);
    try {
      await conectar(p);
      await ir(p, 'resumen');
      await p.click('#resumen-categorizar');
      await tocar(p, '#categorizar', 'Hogar');
      await tocar(p, '#categorizar', 'Deshacer');
      await p.keyboard.press('Escape');

      extras.push(pago(22, 0, { description: 'Supermercado Día' }), pago(23, 0, { description: 'Café Martínez' }));
      await ir(p, 'ajustes');
      expect(await p.$eval('#reglas-vacio', (e) => (e as HTMLElement).hidden)).toBe(false);
      await p.click('#sincronizar');
      await estado(p, 'Sincronizado: ');
      await new Promise((ok) => setTimeout(ok, 300));
      expect(await texto(p, '#estado')).not.toContain('reglas');
      await ir(p, 'movs');
      expect((await categoriaDe(p, 'Café Martínez')).every((s) => s.includes('Sin categoría'))).toBe(true);
      expect((await categoriaDe(p, 'Supermercado Día')).every((s) => s.includes('Sin categoría'))).toBe(true);
    } finally { await cerrar(); }
  });

  it('reglas: se ven en Ajustes, se renombran y se borran con doble toque', async () => {
    const { p, problemas, cerrar } = await abrir();
    try {
      await conectar(p);
      await ir(p, 'ajustes');
      expect(await visible(p, '#reglas-vacio')).toBe(true);
      expect(await visible(p, '#reglas')).toBe(false);

      await ir(p, 'resumen');
      await p.click('#resumen-categorizar');
      await tocar(p, '#categorizar', 'Supermercado');
      await p.keyboard.press('Escape');
      await ir(p, 'ajustes');
      expect(await visible(p, '#reglas-vacio')).toBe(false);
      expect(await texto(p, '#reglas')).toContain('Supermercado Día');
      expect(await texto(p, '#reglas')).toContain('Supermercado');

      await tocar(p, '#reglas', 'Supermercado Día');
      expect(await texto(p, '#hoja-regla')).toContain('Descripción: «Supermercado Día»');
      await p.type('#hoja-regla input[type="text"]', 'Súper Día');
      await p.keyboard.press('Enter');
      await cerrada(p, 'hoja-regla');
      expect(await texto(p, '#estado')).toContain('Regla guardada');
      expect(await texto(p, '#reglas')).toContain('Súper Día');
      await ir(p, 'movs');
      expect((await p.$$eval('#lista .mov-titulo', (t) => t.map((x) => x.textContent))).filter((x) => x === 'Súper Día').length).toBeGreaterThan(0);
      await abrirMovimiento(p, 'Súper Día');
      expect(await texto(p, '#hoja')).toContain('siempre en Supermercado · se muestra como Súper Día');
      await p.keyboard.press('Escape');

      await recargar(p);
      await estado(p, 'Sincronizado');
      await ir(p, 'ajustes');
      await tocar(p, '#reglas', 'Súper Día');
      expect(await p.$eval('#hoja-regla input[type="text"]', (i) => (i as HTMLInputElement).value)).toBe('Súper Día');
      await tocar(p, '#hoja-regla', 'Borrar regla');
      expect(await visible(p, '#hoja-regla')).toBe(true);
      await tocar(p, '#hoja-regla', 'Tocá de nuevo');
      await cerrada(p, 'hoja-regla');
      expect(await visible(p, '#reglas-vacio')).toBe(true);
      await ir(p, 'movs');
      expect(await p.$$eval('#lista .mov-titulo', (t) => t.some((x) => x.textContent === 'Súper Día'))).toBe(false);
      expect(problemas).toEqual([]);
    } finally { await cerrar(); }
  });

  it('reglas: se crean desde el detalle de un movimiento, aplican la categoría y validan que haya algo', async () => {
    const { p, cerrar } = await abrir();
    try {
      await conectar(p);
      await ir(p, 'movs');
      await abrirMovimiento(p, 'Gimnasio');
      await editar(p);
      expect(await texto(p, '#hoja')).toContain('Crear una regla para este comercio');
      await tocar(p, '#hoja', 'Crear una regla');
      await p.keyboard.press('Enter');
      expect(await texto(p, '#hoja-regla .error')).toContain('Elegí una categoría');
      expect(await visible(p, '#hoja-regla')).toBe(true);
      await tocar(p, '#hoja-regla', 'Ocio');
      await p.keyboard.press('Enter');
      await cerrada(p, 'hoja-regla');
      expect(await texto(p, '#estado')).toContain('Regla guardada y aplicada a 1 gasto');
      expect(await texto(p, '#hoja')).toContain('Regla: siempre en Ocio');
      expect((await categoriaDe(p, 'Gimnasio')).join()).toContain('Ocio');
    } finally { await cerrar(); }
  });

  it('reglas: una copia con reglas se restaura y una vieja sin reglas también', async () => {
    const { p, problemas, cerrar } = await abrir();
    try {
      await conectar(p);
      const archivo = join(carpeta, 'con-reglas.json');
      writeFileSync(archivo, JSON.stringify({
        app: 'mensualidad', version: 6, movimientos: [],
        reglas: [{ clave: 'netflix', descripcion: 'Netflix', categoria: 'suscripciones', nombre: 'Net' }, { clave: 'x', descripcion: 5 }],
      }));
      await ir(p, 'ajustes');
      await (await p.$('#importar'))!.uploadFile(archivo);
      await estado(p, 'Copia restaurada');
      expect(await texto(p, '#reglas')).toContain('Net');
      expect(await p.$$('#reglas li')).toHaveLength(1);

      const vieja = join(carpeta, 'sin-reglas.json');
      writeFileSync(vieja, JSON.stringify({ app: 'mensualidad', version: 5, movimientos: [] }));
      await (await p.$('#importar'))!.uploadFile(vieja);
      await estado(p, 'Copia restaurada');
      expect(await p.$$('#reglas li')).toHaveLength(1);
      expect(problemas).toEqual([]);
    } finally { await cerrar(); }
  });

  it('los movimientos muestran la hora, y el detalle la fecha completa con hora', async () => {
    const { p, problemas, cerrar } = await abrir();
    try {
      await conectar(p);
      const hora = /\b\d{2}:\d{2}\b/;
      await ir(p, 'movs');
      expect(await p.$$eval('#lista .mov-sub', (s) => s.every((e) => /^\d{2}:\d{2} · /.test(e.textContent ?? '')) && s.length > 0)).toBe(true);
      await abrirMovimiento(p, 'Gimnasio');
      expect(await texto(p, '#hoja')).toMatch(/\d{1,2} de [a-z]+, 12:00 ·/);
      expect(await texto(p, '#hoja')).toMatch(hora);
      expect(problemas).toEqual([]);
    } finally { await cerrar(); }
  });

  it('traspasos: avisa en Resumen, sugiere la meta que coincide, la vincula y se puede deshacer', async () => {
    const { p, problemas, cerrar } = await abrir([RESERVA]);
    try {
      await conectar(p);
      await ir(p, 'resumen');
      expect(await visible(p, '#resumen-aportes')).toBe(false);

      await crearMetaViaje(p, '1000');
      await ir(p, 'resumen');
      expect(await visible(p, '#resumen-aportes')).toBe(true);
      expect(await texto(p, '#resumen-aportes-texto')).toContain('1 traspaso');

      await p.click('#resumen-revisar');
      expect(await texto(p, '#hoja-revision')).toContain('¿Fue un aporte');
      expect(await texto(p, '#hoja-revision')).toContain('Viaje · coincide');
      await tocar(p, '#hoja-revision', 'Viaje');
      expect(await visible(p, '#hoja-revision')).toBe(false);
      expect(await visible(p, '#resumen-aportes')).toBe(false);

      await ir(p, 'metas');
      expect(await texto(p, '#metas')).toContain('Cumplida');
      await tocar(p, '#metas', 'Ver aportes');
      expect(await texto(p, '#hoja-aporte')).toContain('de un traspaso');
      await p.keyboard.press('Escape');

      await recargar(p);
      await ir(p, 'movs');
      await abrirMovimiento(p, 'Reserva viaje');
      expect(await texto(p, '#hoja')).toContain('Viaje');
      await editar(p);
      expect(await texto(p, '#hoja')).toContain('Registrado como aporte a Viaje');
      await tocar(p, '#hoja', 'Quitar de la meta');
      expect(await texto(p, '#hoja')).not.toContain('Registrado como aporte');
      await p.keyboard.press('Escape');
      await ir(p, 'resumen');
      expect(await visible(p, '#resumen-aportes')).toBe(true);
      expect(problemas).toEqual([]);
    } finally { await cerrar(); }
  });

  it('traspasos: al sincronizar pregunta solo por los traspasos nuevos que coinciden con una meta', async () => {
    const extras: object[] = [];
    const { p, problemas, cerrar } = await abrir(extras);
    try {
      await conectar(p);
      await crearMetaViaje(p, '1000');
      await ir(p, 'ajustes');
      expect(await visible(p, '#hoja-revision')).toBe(false);

      extras.push(RESERVA);
      await p.click('#sincronizar');
      await p.waitForFunction(() => (document.querySelector('#hoja-revision') as HTMLDialogElement).open, { timeout: 10_000 });
      expect(await texto(p, '#hoja-revision')).toContain('¿Fue un aporte');
      expect(await texto(p, '#hoja-revision')).toContain('Viaje · coincide');

      await p.keyboard.press('Escape');
      await p.click('#sincronizar');
      await estado(p, 'Sincronizado');
      await new Promise((ok) => setTimeout(ok, 300));
      expect(await p.$eval('#hoja-revision', (d) => (d as HTMLDialogElement).open)).toBe(false);
      await ir(p, 'resumen');
      expect(await visible(p, '#resumen-aportes')).toBe(true);
      expect(problemas).toEqual([]);
    } finally { await cerrar(); }
  });

  it('traspasos: al volver a la app sincroniza sola, pero no más de una vez por minuto', async () => {
    const extras: object[] = [];
    const { p, cerrar } = await abrir(extras);
    try {
      await conectar(p);
      await crearMetaViaje(p, '1000');
      const volver = () => p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      const abierta = () => p.$eval('#hoja-revision', (d) => (d as HTMLDialogElement).open);

      extras.push(RESERVA);
      await volver();
      await new Promise((ok) => setTimeout(ok, 500));
      expect(await abierta()).toBe(false);

      await p.evaluate(() => { const real = Date.now; Date.now = () => real() + 120_000; });
      await volver();
      await p.waitForFunction(() => (document.querySelector('#hoja-revision') as HTMLDialogElement).open, { timeout: 10_000 });
      expect(await texto(p, '#hoja-revision')).toContain('¿Fue un aporte');
    } finally { await cerrar(); }
  });

  const RESERVA2 = pago(16, 0, { description: 'Reserva viaje 2', operation_type: 'account_fund', payer_id: 111, collector_id: 111, transaction_amount: 1000 });

  it('traspasos: la revisión es simple y pasa por todos, aunque el primer aporte cambie la cuota', async () => {
    const { p, problemas, cerrar } = await abrir([RESERVA, RESERVA2]);
    try {
      await conectar(p);
      await crearMetaViaje(p, '1000');
      await ir(p, 'resumen');
      expect(await texto(p, '#resumen-aportes-texto')).toContain('2 traspasos');

      await p.click('#resumen-revisar');
      const hoja = () => texto(p, '#hoja-revision');
      expect(await hoja()).toContain('1 de 2');
      expect(await hoja()).toContain('¿Fue un aporte? Elegí la meta');
      expect(await hoja()).not.toContain('Tipo');
      expect(await hoja()).not.toContain('Listo');
      expect(await p.$$('#hoja-revision [aria-label="Tipo de movimiento"]')).toHaveLength(0);
      expect(await p.$$eval('#hoja-revision button', (b) => b.map((x) => x.textContent))).toEqual(['×', 'Viaje · coincide', 'No fue un aporte']);

      await tocar(p, '#hoja-revision', 'Viaje');
      expect(await visible(p, '#hoja-revision')).toBe(true);
      expect(await hoja()).toContain('2 de 2');
      expect(await hoja()).toContain('Viaje · coincide');
      await tocar(p, '#hoja-revision', 'Viaje');
      expect(await visible(p, '#hoja-revision')).toBe(false);
      expect(await visible(p, '#resumen-aportes')).toBe(false);
      await ir(p, 'metas');
      expect(await texto(p, '#metas')).toContain('$\u00a02.000 de $\u00a01.000');
      expect(problemas).toEqual([]);
    } finally { await cerrar(); }
  });

  it('traspasos: la revisión se cierra con la cruz o tocando afuera y lo pendiente sigue avisado', async () => {
    const { p, cerrar } = await abrir([RESERVA, RESERVA2]);
    try {
      await conectar(p);
      await crearMetaViaje(p, '1000');
      await ir(p, 'resumen');
      const abierta = () => p.$eval('#hoja-revision', (d) => (d as HTMLDialogElement).open);

      await p.click('#resumen-revisar');
      expect(await abierta()).toBe(true);
      await p.click('#hoja-revision .revision-cerrar');
      expect(await abierta()).toBe(false);
      expect(await texto(p, '#resumen-aportes-texto')).toContain('2 traspasos');

      await p.click('#resumen-revisar');
      await tocar(p, '#hoja-revision', 'No fue un aporte');
      await p.$eval('#hoja-revision', (d) => (d as HTMLElement).click());
      expect(await abierta()).toBe(false);
      expect(await texto(p, '#resumen-aportes-texto')).toContain('1 traspaso');
    } finally { await cerrar(); }
  });

  it('traspasos: "No es un aporte" no vuelve a preguntar, ni después de recargar, hasta volver a preguntar', async () => {
    const { p, cerrar } = await abrir([RESERVA]);
    try {
      await conectar(p);
      await crearMetaViaje(p, '1000');
      await ir(p, 'resumen');
      await p.click('#resumen-revisar');
      await tocar(p, '#hoja-revision', 'No fue un aporte');
      expect(await visible(p, '#hoja-revision')).toBe(false);
      expect(await visible(p, '#resumen-aportes')).toBe(false);

      await recargar(p);
      await ir(p, 'resumen');
      expect(await visible(p, '#resumen-aportes')).toBe(false);

      await ir(p, 'movs');
      await abrirMovimiento(p, 'Reserva viaje');
      await editar(p);
      expect(await texto(p, '#hoja')).toContain('Marcaste este traspaso como no aporte');
      await tocar(p, '#hoja', 'Volver a preguntar');
      await p.keyboard.press('Escape');
      await ir(p, 'resumen');
      expect(await visible(p, '#resumen-aportes')).toBe(true);
    } finally { await cerrar(); }
  });

  it('traspasos: un monto dentro del 5 % de la cuota se sugiere y se registra con el monto real', async () => {
    const { p, cerrar } = await abrir([RESERVA]);
    try {
      await conectar(p);
      await crearMetaViaje(p, '1030');
      await ir(p, 'resumen');
      expect(await visible(p, '#resumen-aportes')).toBe(true);
      await p.click('#resumen-revisar');
      await tocar(p, '#hoja-revision', 'Viaje');
      await ir(p, 'metas');
      expect(await texto(p, '#metas')).toContain('$\u00a01.000 de $\u00a01.030');
    } finally { await cerrar(); }
  });

  it('traspasos: un monto distinto no se sugiere, pero se puede marcar a mano como aporte', async () => {
    const { p, cerrar } = await abrir([RESERVA]);
    try {
      await conectar(p);
      await crearMetaViaje(p, '5000');
      await ir(p, 'resumen');
      expect(await visible(p, '#resumen-aportes')).toBe(false);

      await ir(p, 'movs');
      await abrirMovimiento(p, 'Reserva viaje');
      expect(await p.$$eval('#hoja .ficha', (e) => e.length)).toBe(0);
      await tocar(p, '#hoja', '¿Esto puede ser un aporte?');
      expect(await texto(p, '#hoja-revision')).toContain('Elegí la meta');
      expect(await texto(p, '#hoja-revision')).not.toContain('coincide');
      await tocar(p, '#hoja-revision', 'Viaje');
      await cerrada(p, 'hoja-revision');
      expect(await texto(p, '#hoja')).toContain('Viaje');
      expect(await texto(p, '#hoja')).not.toContain('¿Esto puede ser un aporte?');
      await editar(p);
      expect(await texto(p, '#hoja')).toContain('Registrado como aporte a Viaje');
      await p.keyboard.press('Escape');
      await ir(p, 'metas');
      expect(await texto(p, '#metas')).toContain('$\u00a01.000 de $\u00a05.000');
    } finally { await cerrar(); }
  });

  it('restaura los topes de una copia nueva', async () => {
    const { p, cerrar } = await abrir();
    const archivo = join(carpeta, 'copia-con-topes.json');
    writeFileSync(archivo, JSON.stringify({ app: 'mensualidad', version: 3, categorias: [{ id: 'ocio', nombre: 'Ocio' }],
      topes: [{ categoria: 'ocio', centavos: 123400 }], movimientos: [] }));
    try {
      await p.goto(url);
      await estado(p, 'Cargá tu token');
      await ir(p, 'ajustes');
      await (await p.$('#importar'))!.uploadFile(archivo);
      await estado(p, 'Copia restaurada');
      expect(await p.$$eval('#cats small', (s) => s.map((x) => x.textContent))).toEqual([expect.stringContaining('1.234')]);
      await ir(p, 'resumen');
      expect(await visible(p, '#resumen-pendientes')).toBe(false);
    } finally { await cerrar(); }
  });

  const autenticador = async (p: Page, hasPrf: boolean) => {
    const cdp = await p.createCDPSession();
    await cdp.send('WebAuthn.enable');
    const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', { options: {
      protocol: 'ctap2', ctap2Version: 'ctap2_1', transport: 'internal', hasResidentKey: true,
      hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf,
    } });
    return (isUserVerified: boolean) => cdp.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified });
  };
  const claves = (p: Page) => p.evaluate(() => new Promise<string[]>((listo) => {
    const r = indexedDB.open('mensualidad', 1);
    r.onsuccess = () => {
      const pedido = r.result.transaction('archivos').objectStore('archivos').getAllKeys();
      pedido.onsuccess = () => { r.result.close(); listo(pedido.result.map(String)); };
    };
  }));

  it('cifra con Face ID, pide desbloquear al volver y entra con la llave o el código', async () => {
    const { p, problemas, cerrar } = await abrir();
    try {
      const verificar = await autenticador(p, true);
      await conectar(p);
      await ir(p, 'ajustes');
      await p.click('#cifrado-activar');
      await tocar(p, '#hoja-cifrado', 'Continuar');
      await tocar(p, '#hoja-cifrado', 'Confirmar');
      await p.waitForSelector('#hoja-cifrado .codigo');
      const codigo = await texto(p, '#hoja-cifrado .codigo');
      expect(await claves(p)).toEqual(['db']);
      await tocar(p, '#hoja-cifrado', 'Ya lo guardé');
      await cerrada(p, 'hoja-cifrado');
      expect(await claves(p)).toEqual(['boveda']);

      await p.reload();
      await estado(p, 'Sincronizado');
      expect(await visible(p, '#bloqueo')).toBe(false);
      expect(await claves(p)).toEqual(['boveda']);

      await verificar(false);
      await p.reload();
      await p.waitForSelector('#bloqueo', { visible: true });
      expect(await texto(p, '#resumen-ultimos')).toBe('');
      expect(await texto(p, '#bloqueo-mensaje')).toBe('');
      await p.click('#bloqueo-llave');
      await p.waitForFunction(() => document.querySelector('#bloqueo-mensaje')!.textContent!.includes('No se confirmó'));
      await p.click('#bloqueo summary');
      await p.type('#bloqueo-codigo', 'AAAA');
      await tocar(p, '#bloqueo-form', 'Entrar');
      await p.waitForFunction(() => document.querySelector('#bloqueo-mensaje')!.textContent!.includes('no es correcto'));
      await p.$eval('#bloqueo-codigo', (i) => { (i as HTMLInputElement).value = ''; });
      await p.type('#bloqueo-codigo', codigo);
      await tocar(p, '#bloqueo-form', 'Entrar');
      await estado(p, 'Sincronizado');

      await ir(p, 'ajustes');
      p.once('dialog', (d) => void d.accept());
      await p.click('#cifrado-desactivar');
      await estado(p, 'Cifrado desactivado');
      expect(await claves(p)).toEqual(['db']);
      expect(problemas).toEqual([]);
    } finally { await cerrar(); }
  });

  it('muestra la última sincronización y deja ir a meses anteriores aunque haya movimientos nuevos', async () => {
    const extras: object[] = [];
    const { p, cerrar } = await abrir(extras);
    try {
      await p.goto(url);
      await estado(p, 'Cargá tu token');
      expect(await visible(p, '#ultima-sync')).toBe(false);
      await conectar(p);
      expect(await texto(p, '#ultima-sync')).toMatch(/^Última sincronización: Hoy, \d{2}:\d{2}$/);
      extras.push(pago(99, 0, { description: 'Recién llegado' }));
      await p.click('#sincronizar');
      await p.waitForFunction(() => document.getElementById('lista')!.textContent!.includes('Recién llegado'));
      await ir(p, 'movs');
      await p.click('#filtros-abrir');
      await tocar(p, '#hoja-filtros', 'Mes');
      await tocar(p, '#hoja-filtros', 'Listo');
      expect(await p.$eval('#mes-anterior', (b) => (b as HTMLButtonElement).disabled)).toBe(false);
    } finally { await cerrar(); }
  });

  it('si el teléfono no permite cifrar, deja los datos como estaban', async () => {
    const { p, cerrar } = await abrir();
    try {
      await autenticador(p, false);
      await conectar(p);
      await ir(p, 'ajustes');
      await p.click('#cifrado-activar');
      await tocar(p, '#hoja-cifrado', 'Continuar');
      await tocar(p, '#hoja-cifrado', 'Confirmar');
      await p.waitForFunction(() => document.querySelector('#hoja-cifrado .error')!.textContent!.includes('no permite cifrar'));
      expect(await claves(p)).toEqual(['db']);
    } finally { await cerrar(); }
  });
});
