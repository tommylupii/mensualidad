# Mensualidad

PWA personal para llevar el registro de gastos e ingresos desde Mercado Pago. Los datos viven en el teléfono (SQLite en IndexedDB) y no hay servidor. Se publica en GitHub Pages desde `main`, carpeta `docs/`.

## Cómo trabajar

- **Despejar las dudas antes de empezar.** Si algo del pedido no está claro, o hay más de una forma razonable de hacerlo, preguntarle al usuario antes de escribir código. No suponer. Solo se decide a criterio propio cuando el usuario lo dice explícitamente ("hacé lo que te parezca").
- **Una rama por cada cosa nueva.** Salir siempre de `main` actualizado, con nombre `feat/...`, `fix/...` o `chore/...`. Nunca trabajar directo sobre `main`.
- **Commits atómicos.** Cada commit hace una sola cosa, deja el proyecto compilando y con los tests en verde, y tiene un mensaje corto en español, en imperativo ("Agrega categorías"). No mezclar refactors, funciones y configuración en un mismo commit.
- **Tests.** Cada función nueva y cada arreglo llevan su test. Antes de unir una rama a `main` tienen que pasar `npm test` y `npm run build`.
- **Cambios en la base de datos.** El teléfono ya tiene datos guardados: toda modificación del esquema va como migración (`PRAGMA user_version`) con un test que parta de una base vieja. Las copias exportadas de versiones anteriores tienen que poder restaurarse.
- **Publicar.** La app compilada se genera en `docs/` con `npm run build` y se sube en su propio commit (`build: ...`), al final de la rama. Antes de hacer commit, push o unir a `main`, mostrar qué cambia y esperar el visto bueno del usuario.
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

- `npm test`: tests
- `npm run build`: compila en `docs/`
- `npm run dev`: servidor de desarrollo
- `npm run telefono`: servidor de desarrollo visible desde el teléfono, en la misma red Wi-Fi, para ver los cambios sin publicar
- `node probar_sync.mjs`: prueba la sincronización con el token real, sin guardar nada
