import { azar } from './cifrado';

type Bytes = Uint8Array<ArrayBuffer>;

export const SIN_SOPORTE = 'Este teléfono o navegador no permite cifrar con Face ID. Tus datos siguen como estaban.';

export const hayLlaves = () => typeof PublicKeyCredential !== 'undefined' && !!navigator.credentials;

const secretoDe = (c: PublicKeyCredential): Bytes | undefined => {
  const r = c.getClientExtensionResults().prf?.results?.first;
  return r ? new Uint8Array(r as ArrayBuffer) : undefined;
};

export async function crearLlave(sal: Bytes): Promise<Bytes> {
  if (!hayLlaves()) throw new Error(SIN_SOPORTE);
  const c = await navigator.credentials.create({
    publicKey: {
      challenge: azar(32),
      rp: { name: 'Mensualidad', id: location.hostname },
      user: { id: azar(16), name: 'Mensualidad', displayName: 'Mensualidad' },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', residentKey: 'preferred', userVerification: 'required' },
      extensions: { prf: { eval: { first: sal } } },
    },
  }) as PublicKeyCredential;
  return new Uint8Array(c.rawId);
}

export async function pedirSecreto(credencial: Bytes, sal: Bytes, signal?: AbortSignal): Promise<Bytes> {
  if (!hayLlaves()) throw new Error(SIN_SOPORTE);
  const c = await navigator.credentials.get({
    signal,
    publicKey: {
      challenge: azar(32),
      rpId: location.hostname,
      allowCredentials: [{ type: 'public-key', id: credencial }],
      userVerification: 'required',
      extensions: { prf: { eval: { first: sal } } },
    },
  }) as PublicKeyCredential;
  const secreto = secretoDe(c);
  if (!secreto) throw new Error(SIN_SOPORTE);
  return secreto;
}

export const mensajeDeLlave = (e: unknown) =>
  e instanceof DOMException && e.name === 'NotAllowedError' ? 'No se confirmó con Face ID. Probá de nuevo.'
    : e instanceof Error && e.message === SIN_SOPORTE ? SIN_SOPORTE
      : 'No se pudo usar Face ID. Tus datos no se tocaron.';
