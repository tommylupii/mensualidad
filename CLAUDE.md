# Mensualidad

PWA personal para llevar el registro de gastos e ingresos desde Mercado Pago. Los datos viven en el teléfono (SQLite en IndexedDB) y no hay servidor. Se publica en GitHub Pages desde `main`, carpeta `docs/`.

## Cómo trabajar

- **Despejar las dudas antes de empezar.** Si algo del pedido no está claro, o hay más de una forma razonable de hacerlo, preguntarle al usuario antes de escribir código. No suponer. Solo se decide a criterio propio cuando el usuario lo dice explícitamente ("hacé lo que te parezca").
- **Una rama por cada cosa nueva.** Salir siempre de `main` actualizado, con nombre `feat/...`, `fix/...` o `chore/...`. Nunca trabajar directo sobre `main`.
- **Commits atómicos.** Cada commit hace una sola cosa, deja el proyecto compilando y con los tests en verde, y tiene un mensaje corto en español, en imperativo ("Agrega categorías"). No mezclar refactors, funciones y configuración en un mismo commit.
- **Tests.** Cada función nueva y cada arreglo llevan su test: unitarios en `tests/` y, si cambia algo que se ve o se toca, una prueba en el navegador en `e2e/`.
- **Verificación automática.** Los hooks de `.githooks/` corren solos: al commitear (tipos y tests), al unir (lo mismo, y en `main` también que `docs/` esté al día) y al subir (más las pruebas del navegador; al subir `main` también `docs/`). GitHub vuelve a correr todo en cada subida (`.github/workflows/pruebas.yml`). Nunca saltearlos con `--no-verify`: si fallan, se arregla la causa.
- **Cambios en la base de datos.** El teléfono ya tiene datos guardados: toda modificación del esquema va como migración (`PRAGMA user_version`) con un test que parta de una base vieja. Las copias exportadas de versiones anteriores tienen que poder restaurarse.
- **Respaldo antes de unir.** Antes de unir cualquier rama a `main`, hacer un respaldo local con `npm run respaldo` (guarda todo el historial en `~/mensualidad-respaldos/`, fuera del repositorio, y conserva los últimos 10). Si algo sale mal se recupera con `git clone <archivo>.bundle`. Está forzado: los `git merge` de Claude Code se bloquean (`.claude/settings.json`) y las uniones en `main` con git también (`.githooks/pre-merge-commit`) si no hay un respaldo de los últimos 30 minutos. El respaldo se hace en un comando aparte, antes del merge.
- **Publicar.** La app compilada se genera en `docs/` con `npm run build` y se sube en su propio commit (`build: ...`), al final de la rama. El usuario autorizó subir las ramas y unirlas a `main` sin pedir permiso cada vez: con las verificaciones en verde y el respaldo hecho, se sube, se une y se publica, y después se cuenta qué se publicó. Siguen necesitando confirmación explícita las acciones destructivas: `push --force`, reescribir el historial o borrar ramas remotas.
- **Seguimiento.** Las tareas están en el tablero de Trello "Mensualidad". Al empezar una tarjeta pasa a "En curso" y recién pasa a "Hecho" cuando el usuario confirma que funciona en su teléfono.

## Reglas del código

- Sin comentarios en el código.
- Todo texto de terceros (descripciones de pagos) se muestra con `textContent`, nunca con `innerHTML`.
- La política de seguridad del navegador solo permite conectarse a la propia app y a `api.mercadopago.com`.
- El token de Mercado Pago nunca va en el código, en un commit, en una copia exportada ni en el chat.
- No mezclar monedas en los totales.

## Datos privados

- Los commits de este repositorio usan la identidad `tommylupii` con el correo privado de GitHub. No cambiarla.
- `probar_mp.py` y `probar_sync.mjs` son herramientas locales con token real: no se suben.
- El repositorio es público: no incluir montos, descripciones ni datos de movimientos reales, ni siquiera en los tests.

## Comandos

- `npm test`: tests unitarios
- `npm run test:e2e`: pruebas de la app completa en el navegador (necesita Chrome)
- `npm run verificar`: tipos y tests unitarios
- `npm run verificar:docs`: comprueba que `docs/` coincida con el código
- `npm run build`: compila en `docs/`
- `npm run respaldo`: copia local de todo el historial, para hacer antes de unir a `main`
- `npm run dev`: servidor de desarrollo
- `npm run telefono`: servidor de desarrollo visible desde el teléfono, en la misma red Wi-Fi, para ver los cambios sin publicar
- `npm install` activa los hooks en un clon nuevo (`core.hooksPath`)
- `node probar_sync.mjs`: prueba la sincronización con el token real, sin guardar nada
