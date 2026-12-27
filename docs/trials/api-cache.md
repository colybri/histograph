# Prueba técnica: API en la CDN y límites de coste

- **Fecha:** 2026-12-27
- **Preguntas:** ¿puede la CDN guardar una consulta GraphQL fijada? ¿Se rechaza una demasiado costosa antes de que trabaje el servidor?
- **Respuesta:** sí a las dos, en local. Falta repetir la primera en Cloudflare, porque aún no hay cuenta ni dominio.

## Consultas fijadas

La web pide `GET /graphql/queries/<hash>?variables=<json>`. El hash sale del texto de la consulta, así que cambiarla cambia su dirección. Las consultas conocidas están en `packages/contracts/persisted-queries.json`.

Medido con nginx como caché delante de la API, 20 clientes a la vez y una consulta que tarda unos 50 ms en resolverse:

| Situación | Resultado |
| --- | --- |
| 5000 peticiones de una consulta ya guardada | Ninguna llega a la API. Mediana de 2 ms y percentil 95 de 8 ms |
| 50 peticiones a la vez de una sin guardar | La API trabaja una sola vez |
| Copia caducada, a los 5 minutos | Se sirve al momento y se renueva por detrás |
| API caída, con copia guardada | Se sigue sirviendo la copia, durante un día |
| API caída, sin copia | Error 502 |

Los errores no se guardan nunca. Tampoco se admiten otros parámetros en la dirección, porque servirían para esquivar la caché.

## Lo que hay que configurar en Cloudflare

Según su documentación, sin probar todavía:

- [No guarda JSON por defecto](https://developers.cloudflare.com/cache/concepts/default-cache-behavior/). Hace falta una regla de caché que marque `/graphql/queries/*` como apto y respete las cabeceras de la API.
- [`s-maxage` impide servir copias caducadas](https://developers.cloudflare.com/cache/concepts/cache-control/). Por eso la API usa la cabecera [`CDN-Cache-Control`](https://developers.cloudflare.com/cache/concepts/cdn-cache-control/), aparte de la del navegador.
- «Always Online» debe estar apagado, porque anula el servicio de copias cuando la API falla.
- La copia se sirve ante errores 500, 502, 503 y 504. Si cae solo la API, el proxy del servidor responde 502 y funciona. Si cae el servidor entero, hay que comprobarlo.

## Límites de coste

Cada campo cuesta 1, y lo que hay dentro de una lista cuenta una vez por elemento.

| Límite | Valor |
| --- | ---: |
| Coste | 5000 |
| Profundidad | 10 niveles |
| Campos escritos en la consulta | 200 |
| Tamaño del texto | 2000 símbolos |

Se probó una consulta corta que pide 100 estados, 100 vecinos de cada uno y otros 100 de cada vecino. Su coste es de unos 2 millones:

| | Con límites | Sin límites |
| --- | ---: | ---: |
| Tiempo | 2,5 ms | 1264 ms |
| Respuesta | 224 bytes | 29 MB |
| Memoria máxima de la API en la prueba | 119 MB | 595 MB |

Los datos eran inventados y estaban en memoria. Con la base de datos real, no tener límites sería bastante peor.

## Para las fases siguientes

- Toda lista con tamaño de página debe declararlo en su coste. Si no, cuenta como 10 elementos.
- Los valores son un punto de partida. Hay que ajustarlos con las primeras consultas reales de la fase 1.
- Falta limitar la frecuencia por cliente antes de abrir la API: muchas consultas baratas, o la misma con variables distintas, siguen llegando al servidor.
- Un cambio publicado puede tardar 5 minutos en verse en las fichas, y la primera visita después de caducar aún ve la versión anterior. Si molesta, al publicar se puede vaciar la caché de esas direcciones.
