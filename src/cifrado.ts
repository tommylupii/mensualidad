type Bytes = Uint8Array<ArrayBuffer>;

export interface Sellado { iv: Bytes; datos: Bytes }

export interface Boveda {
  version: 1;
  credencial: Bytes;
  sal: Bytes;
  porLlave: Sellado;
  porCodigo: Sellado;
  contenido: Sellado;
}

export type Cabecera = Omit<Boveda, 'contenido'>;

const ALFABETO = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const LARGO_CODIGO = 24;

export const azar = (n: number): Bytes => crypto.getRandomValues(new Uint8Array(n));

export async function sellar(clave: CryptoKey, datos: Bytes): Promise<Sellado> {
  const iv = azar(12);
  return { iv, datos: new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, clave, datos)) };
}

export async function abrirSellado(clave: CryptoKey, s: Sellado): Promise<Bytes> {
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: s.iv }, clave, s.datos));
}

async function derivar(secreto: Bytes, uso: string): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', secreto, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(), info: new TextEncoder().encode(`mensualidad:${uso}`) },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export const normalizarCodigo = (texto: string) => texto.toUpperCase().replace(/[^A-Z0-9]/g, '');

export function nuevoCodigo(): string {
  const letras = [...azar(LARGO_CODIGO)].map((b) => ALFABETO[b % ALFABETO.length]).join('');
  return letras.match(/.{4}/g)!.join('-');
}

const claveDeCodigo = (codigo: string) =>
  derivar(new TextEncoder().encode(normalizarCodigo(codigo)), 'codigo');

const claveDeDatos = (crudo: Bytes) =>
  crypto.subtle.importKey('raw', crudo, 'AES-GCM', false, ['encrypt', 'decrypt']);

export async function crearCabecera(credencial: Bytes, sal: Bytes, secreto: Bytes, codigo: string) {
  const crudo = azar(32);
  const cabecera: Cabecera = {
    version: 1,
    credencial,
    sal,
    porLlave: await sellar(await derivar(secreto, 'llave'), crudo),
    porCodigo: await sellar(await claveDeCodigo(codigo), crudo),
  };
  const clave = await claveDeDatos(crudo);
  crudo.fill(0);
  return { cabecera, clave };
}

export async function claveConLlave(b: Cabecera, secreto: Bytes): Promise<CryptoKey> {
  return claveDeDatos(await abrirSellado(await derivar(secreto, 'llave'), b.porLlave));
}

export async function claveConCodigo(b: Cabecera, codigo: string): Promise<CryptoKey> {
  return claveDeDatos(await abrirSellado(await claveDeCodigo(codigo), b.porCodigo));
}
