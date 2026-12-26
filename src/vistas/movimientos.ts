import { app, guardando } from '../contexto';
import * as bd from '../db';
import { $, crear, fechaLarga, plata } from '../dom';
import { cuenta, mesDe, tipoDe, TIPOS, totales, type Tipo } from '../logica';

export function dibujarMovimientos() {
  const yo = bd.leer(app.db, 'usuario');
  const todos = bd.listar(app.db);
  const categorias = bd.listarCategorias(app.db);
  const select = $<HTMLSelectElement>('mes');
  const actual = mesDe(new Date().toISOString());
  const meses = [...new Set([actual, ...todos.map((m) => mesDe(m.fecha))])].sort().reverse();
  const elegido = meses.includes(select.value) ? select.value : actual;
  select.replaceChildren(...meses.map((m) => new Option(m, m, false, m === elegido)));
  const delMes = todos.filter((m) => mesDe(m.fecha) === elegido);

  $('totales').replaceChildren(...[...totales(delMes, yo)].flatMap(([moneda, t]) => [
    crear('p', `Ingresos: ${plata(t.ingresos, moneda)}`),
    crear('p', `Gastos: ${plata(t.gastos, moneda)}`),
    crear('p', `Ahorro: ${plata(t.ahorro, moneda)}`),
  ]));

  const soloSin = $<HTMLInputElement>('sin-categoria').checked;
  const visibles = delMes.filter(cuenta).filter((m) => !soloSin || (tipoDe(m, yo) === 'gasto' && !m.categoria));
  $('lista').replaceChildren(...visibles.map((m) => {
    const tipoActual = tipoDe(m, yo);
    const li = crear('li');
    const arriba = crear('div');
    arriba.append(crear('span', m.descripcion || m.operacion), crear('strong', plata(m.monto - m.devuelto, m.moneda)));

    const tipo = document.createElement('select');
    tipo.setAttribute('aria-label', 'Tipo');
    for (const t of TIPOS) tipo.add(new Option(t, t, false, t === tipoActual));
    tipo.onchange = () => {
      guardando(() => bd.clasificar(app.db, m.id, tipo.value as Tipo));
      dibujarMovimientos();
    };

    const abajo = crear('div');
    abajo.append(crear('small', `${fechaLarga(new Date(m.fecha), {})} · ${m.operacion}`), tipo);
    li.append(arriba, abajo);

    if (tipoActual === 'gasto') {
      const cat = document.createElement('select');
      cat.setAttribute('aria-label', 'Categoría');
      cat.add(new Option('Sin categoría', ''));
      for (const c of categorias) cat.add(new Option(c.nombre, c.id, false, c.id === m.categoria));
      cat.onchange = () => {
        guardando(() => bd.categorizar(app.db, m.id, cat.value || null));
        dibujarMovimientos();
      };
      const fila = crear('div');
      fila.append(crear('small', 'Categoría'), cat);
      li.append(fila);
    }
    return li;
  }));
}
