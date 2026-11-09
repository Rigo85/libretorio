# Revision de dependencias: 2026-11-08

## Alcance

Correccion local validada con Node 24.21.0 y npm 11.16.0. Sin despliegue,
commit, push, cambios de configuracion, migraciones ni conexiones a produccion.
Se conserva package.json, Express 4 y las versiones de las dependencias directas.
No se usan force, legacy-peer-deps ni overrides nuevos.

El lockfile actualiza exclusivamente:

| Dependencia transitiva | Antes | Despues |
| --- | --- | --- |
| body-parser | 1.20.8 | 1.20.9 |
| follow-redirects | 1.16.1 | 1.16.3 |
| qs | 6.16.0 | 6.16.2 |

## Verificacion

- Instalacion limpia en una copia aislada, sin .env productivo; npm ls --all correcto.
- Audit de ejecucion: 3 paquetes afectados -> 0.
- Audit completo: 32 -> 29; desaparecen las dos alertas altas.
- 190 pruebas correctas en 18 suites; incluye sesion, CSRF, autenticacion,
  catalogo, lecturas, PDF preparado, audio y transporte WebSocket.
- Build completo correcto: TypeScript, lint, recursos estaticos y permisos de 7-Zip.
- Nueva prueba HTTP aislada: JSON, gzip, formularios anidados, compresion invalida,
  bytes posteriores a gzip/deflate y comprobacion posterior de salud.
- Nueva prueba de redireccion: no enviar un header sensible a otro origen cuando
  sensitiveHeaders es un Array creado en otro contexto JavaScript.
- Controles negativos con node_modules locales anteriores: body-parser 1.20.8
  termina el proceso hijo con Z_DATA_ERROR; follow-redirects 1.16.0 filtra el
  header de prueba. Ambos casos pasan con la instalacion corregida.
- El primer control de deflate no reprodujo la caida antigua. Se reforzo con el
  caso gzip publicado antes de considerar validada esa regresion.

Los servidores de pruebas solo escuchan en loopback y se cierran al terminar.
La prueba de fallo del parser se ejecuta en un proceso hijo para no matar Jest.
No se ha probado una explotacion contra el backend desplegado ni se afirma que
la alerta de redirecciones sea explotable a traves del uso actual de Axios.

## Pendientes deliberados

Las 29 entradas restantes son exclusivamente dependencias de desarrollo y se
originan en tres paquetes, con propagacion a Jest, ESLint y sus dependientes:

- minimatch 9.0.9/10.2.6: parche desde 11.0.1, fuera de los rangos ^9 y ^10 de
  sus consumidores actuales.
- glob 10.5.0/13.0.6: parche desde 14.0.2, fuera de los rangos ^10 y ^13 actuales.
- deepmerge 4.3.1: sin version corregida publicada; Jest requiere ^4.3.1.

No se degrada Jest a 25 ni ESLint a 9 por las sugerencias de npm audit fix --force.
No se fuerzan dependencias mayores internas sin revisar sus contratos. Mantener
estos avisos abiertos y reevaluar cuando los consumidores incorporen correcciones
compatibles; los entornos de desarrollo tampoco deben exponerse publicamente.

## Evidencia y siguientes pasos

Evidencia local: ../ops/2026-11-08-dependencies/ respecto al repositorio.
Los node_modules del dev habitual no se reemplazaron: los paquetes candidatos
se instalaron y probaron en stages/Libretorio. Desplegar requiere npm ci con este
lockfile, respaldo y las verificaciones de salud habituales. La biblioteca, DB,
sesiones y servicios productivos no fueron modificados.

Fuentes:
- https://github.com/advisories/GHSA-27r3-jxmh-p828
- https://github.com/advisories/GHSA-mrwp-f3q8-3g9p
- https://github.com/advisories/GHSA-6pq8-jhm2-2vcw
- https://github.com/advisories/GHSA-g3hv-75wg-m249
- https://github.com/advisories/GHSA-3g3m-2fjr-6pw4
- https://github.com/advisories/GHSA-gcqx-w48m-w2h4
