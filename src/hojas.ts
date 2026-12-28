const ZONA = 96;
const DISTANCIA_MINIMA = 8;

export function debeCerrar(desplazamiento: number, milisegundos: number, alto: number): boolean {
  if (desplazamiento <= 0) return false;
  const rapido = milisegundos > 0 && desplazamiento / milisegundos > 0.5 && desplazamiento > 40;
  return rapido || desplazamiento > Math.min(140, alto * 0.35);
}

function conectar(hoja: HTMLDialogElement) {
  let toque: { x: number; y: number; t: number } | null = null;
  let arrastrando = false;
  let dy = 0;

  const volver = () => {
    hoja.classList.add('suelta');
    hoja.style.transform = '';
    setTimeout(() => hoja.classList.remove('suelta', 'arrastrando'), 220);
  };

  hoja.addEventListener('touchstart', (e) => {
    toque = null;
    arrastrando = false;
    if (e.touches.length !== 1 || hoja.scrollTop > 0) return;
    const t = e.touches[0];
    if (t.clientY - hoja.getBoundingClientRect().top > ZONA) return;
    toque = { x: t.clientX, y: t.clientY, t: e.timeStamp };
    dy = 0;
  }, { passive: true });

  hoja.addEventListener('touchmove', (e) => {
    if (!toque) return;
    const t = e.touches[0];
    dy = t.clientY - toque.y;
    if (!arrastrando) {
      if (Math.abs(dy) < DISTANCIA_MINIMA && Math.abs(t.clientX - toque.x) < DISTANCIA_MINIMA) return;
      if (dy <= 0 || Math.abs(t.clientX - toque.x) > Math.abs(dy)) { toque = null; return; }
      arrastrando = true;
      hoja.classList.remove('suelta');
      hoja.classList.add('arrastrando');
    }
    e.preventDefault();
    hoja.style.transform = `translateY(${Math.max(dy, 0)}px)`;
  }, { passive: false });

  const soltar = (e: TouchEvent) => {
    if (!toque || !arrastrando) { toque = null; return; }
    const cierra = e.type === 'touchend' && debeCerrar(dy, e.timeStamp - toque.t, hoja.getBoundingClientRect().height);
    toque = null;
    arrastrando = false;
    if (!cierra) return volver();
    hoja.classList.add('suelta');
    hoja.style.transform = 'translateY(100%)';
    setTimeout(() => {
      hoja.close();
      hoja.style.transform = '';
      hoja.classList.remove('suelta', 'arrastrando');
    }, 200);
  };
  hoja.addEventListener('touchend', soltar);
  hoja.addEventListener('touchcancel', soltar);
}

export function iniciarHojas() {
  document.querySelectorAll<HTMLDialogElement>('dialog#hoja, dialog.hoja-formulario').forEach(conectar);
}
