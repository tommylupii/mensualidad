export function formatearMonto(texto: string, cursor: number): { texto: string; cursor: number } {
  const antes = texto.slice(0, cursor);
  const significativos = (antes.match(/[\d,]/g) ?? []).length;

  let entera = '';
  let decimales: string | null = null;
  for (const c of texto) {
    if (c >= '0' && c <= '9') {
      if (decimales === null) entera += c;
      else if (decimales.length < 2) decimales += c;
    } else if (c === ',' && decimales === null) decimales = '';
  }
  entera = entera.replace(/^0+(?=\d)/, '');
  if (entera === '' && decimales !== null) entera = '0';
  const agrupada = entera.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const resultado = decimales === null ? agrupada : `${agrupada},${decimales}`;

  let vistos = 0;
  let posicion = 0;
  while (posicion < resultado.length && vistos < significativos) {
    if (/[\d,]/.test(resultado[posicion])) vistos++;
    posicion++;
  }
  return { texto: resultado, cursor: posicion };
}

export function conectarMonto(input: HTMLInputElement) {
  input.addEventListener('input', (e) => {
    let crudo = input.value;
    let cursor = input.selectionStart ?? crudo.length;
    const dato = (e as InputEvent).data;
    if (dato === '.' && cursor > 0 && crudo[cursor - 1] === '.' && !crudo.includes(',')) {
      crudo = `${crudo.slice(0, cursor - 1)},${crudo.slice(cursor)}`;
    }
    const { texto, cursor: nuevo } = formatearMonto(crudo, cursor);
    if (texto === input.value) return;
    input.value = texto;
    input.setSelectionRange(nuevo, nuevo);
  });
}
