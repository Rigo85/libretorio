# Auditoria npm: 2026-12-02

Revision de los lockfiles locales de los cuatro servicios, antes de actualizar
dependencias. Los resultados siguientes son la linea base, no el resultado de una
correccion ni una auditoria del arbol instalado en produccion. Se mantienen
separados de la integracion de Turnstile.

| Repositorio | Todas las dependencias | Solo produccion |
| --- | --- | --- |
| Libretorio | 28: 1 critica, 1 alta, 26 moderadas | 1 alta (`ws`) |
| Libretorio-ng | 6: 4 altas, 2 moderadas | 0 |
| Libretorio-Scanner | 18: 1 critica, 3 altas, 14 moderadas | 10: 1 critica, 3 altas, 6 moderadas |
| Libretorio-Metadata-updater | 14: 2 criticas, 2 altas, 10 moderadas | 3: 2 altas, 1 moderada |

Los totales npm incluyen paquetes afectados transitivamente; no son 66 fallos
independientes. Tampoco prueban explotabilidad en todos los caminos del servicio.

## Prioridad

1. Backend: `ws` <8.23.0, agotamiento de memoria por respuestas pong automaticas
   sin limite. Actualizar dentro de la rama 8.x (el rango existente lo admite),
   probar upgrade/autenticacion/heartbeat/reconexion y desplegar con respaldo.
2. Vista: `engine.io`, `http-proxy-middleware`, `socket.io-adapter` y `ws` afectan
   las herramientas de pruebas/servidor dev; no se sirven como procesos en prod.
   `terser` puede filtrar fuentes a traves de sourcemaps al compilar. Actualizar
   transitivas compatibles y repetir build/tests; no exponer dev a Internet.
3. Backend, solo desarrollo: `cross-spawn` <7.1.0 presenta inyeccion de comandos
   al lanzar archivos batch en Windows. El servicio se ejecuta en Linux, por lo
   que esa condicion no describe una ejecucion remota critica en produccion.
4. Backend, desarrollo: cadenas de `glob`, `minimatch`, ESLint, Jest y nodemon.
   La propuesta automatica de npm para parte de Jest implica bajar de version;
   no ejecutar `npm audit fix --force` ni sustituir majors de transitivas a ciegas.
   Resolver primero lo compatible en una copia aislada y revisar el remanente.
5. Scanner, produccion: `body-parser`, `follow-redirects`, `qs`, `ws` y la cadena
   de `glob`/`minimatch` de archiver. `cross-spawn` tambien figura como produccion
   aqui, no solo desarrollo, aunque el aviso requiere Windows/batch. No extrapolar
   al scanner la clasificacion de ese paquete en el backend.
6. Metadata-updater, produccion: `body-parser`, `follow-redirects` y `qs`. En
   desarrollo aparecen ademas `cross-spawn`, `shell-quote` y `minimatch`.

El scanner tiene una propuesta automatica de `archiver` 7 -> 8. No aplicar ese
cambio mayor con `--force`: el ZIP es parte del comportamiento del scanner y
requiere revision especifica. Los parches de parsing HTTP, redirecciones y ws
se deben comprobar primero dentro de los rangos existentes.

Evidencia local del workspace: `ops/2026-12-02-login/reports/*-baseline-all.json`
y `*-baseline-production.json`, generados sin instalar paquetes ni ejecutar jobs.

## Correcciones compatibles validadas

No se uso `--force` ni se cambiaron los rangos de dependencias directas.
Angular conserva 22.2.3; su builder fija dos versiones vulnerables, por lo que
se agregaron overrides limitados al builder: http-proxy-middleware 4.2.2 y
terser 5.51.3. Se actualizaron los lockfiles de los cuatro repositorios.

| Repositorio | Audit completo posterior | Solo produccion |
| --- | --- | --- |
| Backend | 19 moderadas | 0 |
| Angular | 0 | 0 |
| Scanner | 6 moderadas | 5 moderadas |
| Metadata-updater | 2 moderadas | 0 |

No quedan altas ni criticas en los candidatos. El scanner conserva archiver 7:
su cadena archiver-utils/zip-stream/glob/minimatch requiere una migracion mayor
separada. No se considera inalcanzable: `.directory()` tambien usa glob
internamente. No se introdujeron overrides mayores para ocultar estos avisos.
Los restantes del backend y updater afectan herramientas de desarrollo.

Validacion: backend 222 pruebas; Angular 349 y 7 del worker/busqueda; scanner
263 con worker nativo compilado en contenedor sin red; updater 184. Compilacion
y lint de servicios, build productivo Angular y comprobacion TypeScript del
codigo realmente desplegado del scanner/updater con las nuevas dependencias.
El codigo remoto de esos dos servicios difiere del checkout local: el despliegue
de dependencias debe conservarlo, no reemplazarlo por builds locales.

La validacion automatica no sustituye la prueba humana del widget Turnstile
real ni las pruebas prolongadas de lectura/reproduccion. No se iniciaron scans
ni consultas de enriquecimiento para validar estas dependencias.

## Despliegue

Activado en bluetv el 2026-12-02, Node 24.21.0. Los tres servicios arrancaron
sin nuevos errores; se verificaron los hashes de sus fuentes, dist y entorno
durante el cambio exclusivo de dependencias. Scanner y updater se comprobaron
inactivos antes y despues de su reinicio. No se modificaron DB, cuotas ni
contadores de intentos. No se iniciaron trabajos manualmente.

Respaldos verificados por hash, con copia local, bajo
`/media/RIGO7/Libretorio-conf/ops/security-20261202/`:

- Backend: `release-fPDO84`.
- Scanner: `release-GJ1U1C`.
- Metadata-updater: `release-bBxzps`.

Cada respaldo incluye package.json, package-lock.json y node_modules anteriores.
Los modulos anteriores tambien se conservan en el servicio como rollback.
La preparacion productiva uso npm ci --omit=dev --ignore-scripts, restituyo
el permiso de 7za donde corresponde y probo parsing HTTP, redirecciones,
WebSocket y compatibilidad de hashes Argon2 segun el servicio. Se audito el
arbol productivo candidato: backend y updater 0; scanner 5 moderadas.

Turnstile y la vista se publicaron despues, en una operacion separada con
respaldo del codigo, index y entorno que reemplazo. Ver `turnstile-login.md`.

## Fuentes

- ws: https://github.com/advisories/GHSA-37g9-w4hg-h9qr
- cross-spawn: https://github.com/advisories/GHSA-ghv9-86vm-4v8m
- Engine.IO: https://github.com/advisories/GHSA-v775-f652-7rv6
- Proxy: https://github.com/advisories/GHSA-vp89-2qrg-8fwc
- Proxy upgrade: https://github.com/advisories/GHSA-hvp5-3mrg-q5hg
- Terser: https://github.com/advisories/GHSA-6jpm-p5cq-9q44
- glob: https://github.com/advisories/GHSA-3g3m-2fjr-6pw4
- glob ignore: https://github.com/advisories/GHSA-qxr8-q827-836c
- minimatch: https://github.com/advisories/GHSA-g3hv-75wg-m249
- minimatch escape: https://github.com/advisories/GHSA-c859-jr93-m5j4
