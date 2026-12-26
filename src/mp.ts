import { desdePago, type Movimiento } from './logica.ts';

const API = 'https://api.mercadopago.com/v1/payments/search';
const POR_PAGINA = 50;
const DIA = 86_400_000;

export async function buscarMovimientos(
  token: string,
  yo: string,
  desde: Date,
  hasta = new Date(),
  pedir: typeof fetch = (...a) => fetch(...a),
): Promise<Movimiento[]> {
  const filtros: Record<string, string>[] = [{}];
  if (yo) filtros.push({ 'payer.id': yo }, { 'collector.id': yo });
  const encontrados = new Map<string, Movimiento>();

  for (const filtro of filtros) {
    for (let offset = 0; ; offset += POR_PAGINA) {
      const params = new URLSearchParams({
        sort: 'date_last_updated',
        criteria: 'desc',
        range: 'date_last_updated',
        begin_date: desde.toISOString(),
        end_date: hasta.toISOString(),
        limit: String(POR_PAGINA),
        offset: String(offset),
        ...filtro,
      });
      const r = await pedir(`${API}?${params}`, { headers: { Authorization: `Bearer ${token}` } });
      if (!r.ok) {
        const cuerpo = await r.json().catch(() => ({}));
        throw new Error(`Mercado Pago respondió ${r.status}: ${cuerpo.message ?? 'sin detalle'}`);
      }
      const datos = await r.json();
      const pagina: any[] = datos.results ?? [];
      for (const p of pagina) encontrados.set(String(p.id), desdePago(p));
      if (pagina.length === 0 || offset + pagina.length >= (datos.paging?.total ?? 0)) break;
    }
  }
  return [...encontrados.values()];
}

export function desdeCuando(ultima: string, ahora = new Date()): Date {
  return ultima ? new Date(Date.parse(ultima) - 3 * DIA) : new Date(ahora.getTime() - 364 * DIA);
}
