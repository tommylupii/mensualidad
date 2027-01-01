import { activarCofre, cifrado, desactivarCofre, error, estado, usarCofre } from '../contexto';
import { abrirSellado, azar, claveConCodigo, claveConLlave, crearCabecera, nuevoCodigo, type Boveda, type Cabecera } from '../cifrado';
import { crearLlave, mensajeDeLlave, pedirSecreto } from '../llave';
import { $, crear } from '../dom';

const REBLOQUEO = 5 * 60_000;

export function desbloquear({ contenido, ...cabecera }: Boveda): Promise<Uint8Array> {
  const mensaje = $('bloqueo-mensaje');
  $('bloqueo').hidden = false;
  return new Promise((ok) => {
    let pedido: AbortController | undefined;
    const conLlave = async () => {
      pedido?.abort();
      pedido = new AbortController();
      return claveConLlave(cabecera, await pedirSecreto(cabecera.credencial, cabecera.sal, pedido.signal));
    };
    const intentar = async (clave: () => Promise<CryptoKey>, fallo: (e: unknown) => string) => {
      mensaje.textContent = '';
      try {
        const lista = await clave();
        const bytes = await abrirSellado(lista, contenido);
        usarCofre({ cabecera, clave: lista });
        $('bloqueo').hidden = true;
        $<HTMLInputElement>('bloqueo-codigo').value = '';
        ok(bytes);
      } catch (e) { mensaje.textContent = fallo(e); }
    };
    $('bloqueo-llave').onclick = () => intentar(conLlave, mensajeDeLlave);
    $('bloqueo-form').onsubmit = (ev) => {
      ev.preventDefault();
      pedido?.abort();
      void intentar(() => claveConCodigo(cabecera, $<HTMLInputElement>('bloqueo-codigo').value), () => 'Ese código no es correcto.');
    };
    void intentar(conLlave, () => '');
  });
}

function pintarAjuste() {
  $('cifrado-activar').hidden = cifrado();
  $('cifrado-desactivar').hidden = !cifrado();
  $('cifrado-estado').textContent = cifrado()
    ? 'Tus datos están cifrados en este teléfono. Las copias que exportes no lo están.'
    : 'Cifra todo lo guardado en este teléfono y pide Face ID al abrir.';
}

function asistente() {
  const hoja = $<HTMLDialogElement>('hoja-cifrado');
  const sal = azar(32);
  const aviso = crear('p');
  aviso.className = 'error';
  aviso.setAttribute('role', 'alert');

  const paso = (titulo: string, textos: string[], rotulo: string, accion: () => Promise<void>, extra: HTMLElement[] = []) => {
    const boton = crear('button', rotulo) as HTMLButtonElement;
    boton.className = 'boton';
    boton.onclick = async () => {
      aviso.textContent = '';
      boton.disabled = true;
      try { await accion(); } catch (e) { aviso.textContent = mensajeDeLlave(e); }
      boton.disabled = false;
    };
    const cancelar = crear('button', 'Cancelar') as HTMLButtonElement;
    cancelar.className = 'boton secundario';
    cancelar.onclick = () => hoja.close();
    aviso.textContent = '';
    hoja.replaceChildren(crear('h2', titulo), ...textos.map((t) => crear('p', t)), ...extra, aviso, boton, cancelar);
  };

  const mostrarCodigo = (cabecera: Cabecera, clave: CryptoKey, codigo: string) => {
    const caja = crear('p', codigo);
    caja.className = 'codigo';
    paso('Guardá este código', [
      'Es la única forma de entrar si Face ID deja de funcionar. Anotalo fuera del teléfono: no se vuelve a mostrar.',
      'Sin Face ID y sin el código, los datos no se pueden recuperar.',
    ], 'Ya lo guardé, cifrar', async () => {
      await activarCofre({ cabecera, clave });
      hoja.close();
      pintarAjuste();
      estado('Listo: tus datos quedaron cifrados.');
    }, [caja]);
  };

  const confirmar = (credencial: Uint8Array<ArrayBuffer>) => paso('Confirmá con Face ID',
    ['Un paso más para comprobar que sirve para cifrar.'], 'Confirmar', async () => {
      const secreto = await pedirSecreto(credencial, sal);
      const codigo = nuevoCodigo();
      const { cabecera, clave } = await crearCabecera(credencial, sal, secreto, codigo);
      mostrarCodigo(cabecera, clave, codigo);
    });

  const copia = crear('button', 'Exportar copia ahora') as HTMLButtonElement;
  copia.className = 'boton secundario';
  copia.onclick = () => $('exportar').click();
  paso('Activar Face ID', ['Antes de cifrar, exportá una copia de tus datos y guardala en un lugar seguro.'],
    'Continuar', async () => confirmar(await crearLlave(sal)), [copia]);
  hoja.showModal();
}

export function iniciarCifrado() {
  $('cifrado-activar').onclick = asistente;
  $('cifrado-desactivar').onclick = async () => {
    if (!confirm('Tus datos van a quedar sin cifrar en este teléfono. ¿Seguro?')) return;
    await desactivarCofre().then(() => estado('Cifrado desactivado.'), error);
    pintarAjuste();
  };
  let oculta = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') oculta = Date.now();
    else if (cifrado() && oculta && Date.now() - oculta > REBLOQUEO) location.reload();
  });
  pintarAjuste();
}
