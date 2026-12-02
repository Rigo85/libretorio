# Turnstile en el login

## Alcance y activacion

Integracion desplegada y activada el 2026-12-02 en produccion.
No introduce paquetes, tablas, claves Redis, cambios en lectores o navegacion.

Configurar un widget **Managed** en Cloudflare Turnstile para el hostname exacto
`libretorio.rji-services.org`. No necesita pre-clearance ni modificaciones de WAF,
DNS o Access. Guardar las credenciales en el entorno privado del backend, nunca
en el repositorio ni en los assets Angular:

```dotenv
TURNSTILE_ENABLED=1
TURNSTILE_SITE_KEY=<clave publica del widget>
TURNSTILE_SECRET_KEY=<clave secreta del mismo widget>
TURNSTILE_HOSTNAMES=libretorio.rji-services.org
```

El usuario proporciono las claves reales mediante un archivo local privado y
confirmo que el widget autoriza exclusivamente `libretorio.rji-services.org`.
Se preparo `ops/2026-12-02-login/private/turnstile.env` en el workspace padre,
fuera de los repositorios, con permisos 0600 y directorio 0700. El archivo
original de claves tambien quedo con permisos 0600. Se configuro el entorno
privado del backend en produccion durante el despliegue. No se modifico la
cuenta de Cloudflare; el conector de Chrome continua bloqueado.

Comprobacion real negativa de Siteverify, 2026-12-02: HTTP 200 del proveedor,
`success: false`, `invalid-input-response` ante un token deliberadamente invalido;
el middleware devuelve 403 `LOGIN_CHALLENGE_INVALID` y no alcanza las credenciales.
No se obtuvo `invalid-input-secret`. Esta prueba no demuestra todavia que el par
de claves y el widget completen correctamente un challenge en navegador.

La ausencia de configuracion conserva el login anterior. `TURNSTILE_ENABLED=0`
desactiva explicitamente el mecanismo. Si esta activo, la falta de claves o
hostnames impide arrancar, no permite un bypass. Las claves de prueba oficiales
se rechazan en el servidor real de autenticacion: no verifican action/hostname.

## Contrato

- `GET /api/login-challenge`: devuelve solo `{enabled, siteKey?}`, sin cache.
- `POST /api/login`: recibe `turnstileToken` junto a email y password.
- Se conservan CSRF, los limitadores existentes y la regla de sesion unica.
- El limitador de login corre antes de Siteverify, y este antes de consultar
  usuarios o verificar contrasenas.
- Solo se envia a Cloudflare el token y la clave secreta. No se envia email,
  password ni cabeceras/IP aportadas por el cliente.
- Se exige `success === true`, action `login` y hostname incluido exactamente en
  la configuracion. El hostname no se obtiene de Host/X-Forwarded-Host.
- Token vacio/invalido: 400. Rechazado/caducado: 403. Proveedor no disponible,
  respuesta invalida o timeout de cinco segundos: 503. Nunca fail-open.
- No hay reintento automatico de Siteverify. La vista descarta el token tras
  cualquier login fallido y solicita otro; tambien invalida tokens caducados.
- La clave secreta, tokens y errores completos del proveedor no se registran.

El script oficial se carga solo desde el login, no al leer o reproducir. El widget
se retira al salir del componente y se ignoran callbacks de instancias anteriores.
No se persiste el token. Ante un script bloqueado hay un reintento explicito.
El ancho flexible requiere 300 px; por debajo se usa el modo compacto oficial.

## Pruebas y verificacion pendiente

Pruebas automatizadas con el proveedor simulado, sin tocar usuarios ni DB de
produccion. Falta probar la validacion completa del widget real, caducidad,
credenciales incorrectas y login correcto desde desktop/movil en el hostname
autorizado. No se agregara localhost al widget productivo para esa prueba.

Resultado local: 222 pruebas de backend (20 suites), 349 de Angular y 7 de
PDF/busqueda aprobadas; TypeScript, lint del backend y build productivo de Angular
aprobados. La prueba HTTP confirma el orden CSRF -> limitador -> Siteverify ->
credenciales. La configuracion del captcha se trata como endpoint de autenticacion
en el interceptor, evitando limpiezas recursivas de sesion al fallar su carga.

Preview visual aislado en `http://localhost:8450/auth/login`, con la clave publica
oficial de pruebas. No conecta a produccion ni valida usuarios/contrasenas; un
intento de login se rechaza siempre. No usar credenciales reales alli.

El despliegue publico juntos backend, vista compatible y configuracion, con
una breve parada del backend; los index se publicaron al final antes de arrancar.
Los assets anteriores se conservaron para las pestanas abiertas. Quien tenga
abierto el login anterior debe recargarlo para obtener el widget.

Respaldo remoto verificado y copiado localmente:
`/media/RIGO7/Libretorio-conf/ops/turnstile-20261202/login-MwEXm5/before.tar.gz`.
Incluye el entorno anterior y los archivos existentes reemplazados; permisos
privados. Los archivos nuevos sin referencias no interfieren con el rollback.

Comprobaciones realizadas a traves de `https://libretorio.rji-services.org`:

- Configuracion activa sin clave secreta y con Cache-Control no-store.
- Index y bundles publicados: HTTP 200 y hashes del build verificados.
- Login con CSRF valido y sin token: 400 LOGIN_CHALLENGE_REQUIRED.
- Login con CSRF valido y token falso: 403 LOGIN_CHALLENGE_INVALID.
- `/api/me`, catalogo, `/books/` y `/cache/` sin autenticacion: 401.
- Ningun error nuevo de backend al verificar; otros procesos PM2 preservados.

El usuario confirmo un ingreso real desde Chrome de escritorio. Los logs del
2026-12-02 registran login exitoso a las 12:45:41 de Lima y WebSocket autenticado
con solicitud del catalogo raiz a las 12:45:43. El archivo de errores estaba
vacio y no hubo reinicios posteriores al despliegue. Con la proteccion activa
antes de las credenciales, ese ingreso confirma que paso Siteverify y se guardo
la sesion. Quedan pendientes pruebas reales de movil, caducidad, credenciales
incorrectas y logout. Una respuesta negativa de Siteverify por si sola no
prueba un challenge positivo.

## Correccion del cargador asincrono

La primera validacion del usuario mostro que el widget no se renderizaba. La
implementacion inicial llamaba ready() desde script.onload despues de cargar
api.js con async. El script real de Cloudflare rechaza ready() si detecta que se
cargo asincronamente (error 3857), incluso despues del evento load. El doble de
prueba original no reproducia esa restriccion: sus pruebas no bastaban para
avalar la integracion real.

Se sustituyo esa llamada por el parametro oficial onload de api.js, con callback
registrado antes de insertar el script. Se limpia el callback al completar o
fallar y se ignoran callbacks tardios de intentos anteriores. Las nuevas pruebas
incluyen una API cuyo ready() lanza la excepcion del proveedor.

El parche exclusivo de vista se publico sin reiniciar servicios. Respaldo:
`/media/RIGO7/Libretorio-conf/ops/2026-12-02-turnstile-loader/release-2E19JF/`.
Se probaron script real y clave publica oficial de pruebas en Chrome aislado:
widget renderizado, boton habilitado, sin aviso de ready(), sin errores JS.
La prueba con clave de pruebas no equivale a validar las claves productivas;
esa validacion se completo despues con el ingreso real descrito arriba.

El CSP del backend ya estaba desactivado antes de este cambio; no se modifica
como parte de Turnstile. Si se habilita posteriormente, revisar las directivas
oficiales para `challenges.cloudflare.com` y el resto de lectores existentes.

Cloudflare advierte que la deteccion de reutilizacion del token es eventualmente
consistente. No se promete anti-replay estricto instantaneo; se mantienen CSRF y
limites de intentos. No se crea un almacen adicional solo para este control.

## Referencias

- https://developers.cloudflare.com/turnstile/get-started/server-side-validation/
- https://developers.cloudflare.com/turnstile/get-started/client-side-rendering/widget-configurations/
- https://developers.cloudflare.com/turnstile/troubleshooting/testing/
