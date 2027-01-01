# Mensualidad

PWA personal para llevar el registro de gastos e ingresos desde Mercado Pago. Los datos viven en el teléfono (SQLite en IndexedDB) y no hay servidor. Se publica en GitHub Pages desde `main`, carpeta `docs/`.

## Cómo trabajar

- **Commits.** Mensaje corto en español, en imperativo ("Agrega categorías"). Esto pisa al global, que los pide en inglés.
- **Tests.** Cada función nueva y cada arreglo llevan su test: unitarios en `tests/` y, si cambia algo que se ve o se toca, una prueba en el navegador en `e2e/`.
- **Verificación automática.** Los hooks de `.githooks/` corren solos: al commitear (tipos y tests), al unir (lo mismo, y en `main` también que `docs/` esté al día) y al subir (más las pruebas del navegador; al subir `main` también `docs/`). GitHub vuelve a correr todo en cada subida (`.github/workflows/pruebas.yml`).
- **Cambios en la base de datos.** El teléfono ya tiene datos guardados: toda modificación del esquema va como migración (`PRAGMA user_version`) con un test que parta de una base vieja. Las copias exportadas de versiones anteriores tienen que poder restaurarse.
- **Respaldo antes de unir.** Antes de unir cualquier rama a `main`, hacer un respaldo local con `npm run respaldo` (guarda todo el historial en `../mensualidad-respaldos/` (o en la carpeta `RESPALDOS` de `.env`), fuera del repositorio, y conserva los últimos 10). Si algo sale mal se recupera con `git clone <archivo>.bundle`. Está forzado: los `git merge` de Claude Code se bloquean (`.claude/settings.json`) y las uniones en `main` con git también (`.githooks/pre-merge-commit`) si no hay un respaldo de los últimos 30 minutos. El respaldo se hace en un comando aparte, antes del merge.
- **Publicar.** La app compilada se genera en `docs/` con `npm run build` y se sube en su propio commit (`build: ...`), al final de la rama. El usuario autorizó subir las ramas y unirlas a `main` sin pedir permiso (esto pisa al global): con las verificaciones en verde y el respaldo hecho, se sube, se une y se publica. Siguen pidiendo confirmación `push --force`, `reset --hard`, reescribir historial publicado, borrar ramas y descartar cambios.
- **Seguimiento.** Las tareas están en el tablero de Trello "Mensualidad". Al empezar una tarjeta pasa a "En curso" y recién pasa a "Hecho" cuando el usuario confirma que funciona en su teléfono.

## Reglas del código

- Sin comentarios en el código.
- Todo texto de terceros (descripciones de pagos) se muestra con `textContent`, nunca con `innerHTML`.
- El cifrado con Face ID es opcional (WebAuthn PRF + AES-GCM). Sin cifrar, la base está en la clave `db` de IndexedDB; cifrada, en `boveda`, que siempre manda. La clave de datos se envuelve con la llave y con un código de recuperación.
- Face ID necesita HTTPS: no se puede probar con `npm run telefono`, solo en `localhost` o en la app publicada.
- Las pruebas del navegador usan una fecha fija.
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

## Estado del proyecto

@TODO.md
