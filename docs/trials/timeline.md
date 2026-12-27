# Prueba técnica: línea temporal

- **Fecha:** 2026-12-27
- **Pregunta:** ¿se puede mover la línea temporal por 1795-1945, el tramo con más cambios, dentro del [presupuesto de rendimiento](../architecture/README.md#presupuestos-de-rendimiento)?
- **Respuesta:** sí. En el dispositivo de Mario, cambiar de año tarda 16 ms, y el objetivo son 100. El primer mapa no cumple con 4G lento, y hay que vigilarlo en la fase 1.

## Qué se probó

Un prototipo con los territorios de Cliopatria en teselas por épocas, dibujado con MapLibre. Recorre de 3400 a. C. a 2024, con arrastre, reproducción y selección de territorios.

## Resultados

En el dispositivo de Mario, con el botón de medir del prototipo. Falta anotar qué dispositivo es:

| Medida | Resultado | Objetivo |
| --- | ---: | ---: |
| Cambio de año, lo normal | 16 ms | 100 ms |
| Cambio de año, los más lentos | 26 ms | 100 ms |
| Cambio de época, como máximo | 44 ms | 300 ms |

Medido además en un móvil simulado, con el procesador 4 veces más lento y sin tarjeta gráfica:

| Medida | Resultado | Objetivo |
| --- | ---: | ---: |
| Cambio de año, trabajo del procesador | 5 a 9 ms | – |
| Cambio de año, total | 134 ms de mediana, 152 ms en el percentil 95 | 100 ms |
| Cambio de época ya precargada | 133 ms de mediana, 208 ms como máximo | 300 ms |
| Tesela de territorios más pesada, comprimida | 91 KB | 200 KB |
| JavaScript comprimido, sin React | 422 KB | 500 KB |
| Primer mapa, 4G normal (9 Mbps) | 2,4 s | 3 s |
| Primer mapa, 4G lento (1,6 Mbps) | 5,6 s | 3 s |

- **El cambio de año** supera el objetivo solo en la simulación: unos 128 de los 134 ms son dibujar sin tarjeta gráfica, que un dispositivo real sí tiene. La medida real lo confirma.
- **El primer mapa** dio unos 4 s con 4G normal en una medida posterior, con y sin relieve. El prototipo ya cargaba las teselas de otra forma, y no se ha comprobado si esa es la causa. Hay que medirlo otra vez con el mapa definitivo.

## Para la fase 1

- **Mostrar y ocultar territorios con `feature-state`**, no cambiando el filtro de la capa, que cuesta unos 115 ms más en cada cambio de año.
- **Vigilar el JavaScript.** Quedan 78 KB para la interfaz, y React aún no está contado.
- **Cargar el relieve después del primer mapa.**
- **Repetir la medida en un móvil de gama media** en cuanto haya una primera versión del mapa.

## El mapa de la fase 1

Medido el 27 de diciembre de 2026 con la primera versión del mapa, en el mismo móvil simulado y sin tarjeta gráfica:

| Medida | Resultado | Objetivo |
| --- | ---: | ---: |
| Primer mapa, 4G normal (9 Mbps) | 2,2 a 2,4 s | 3 s |
| JavaScript comprimido, con React | 486 KB | 500 KB |
| Cambio de año, total | 355 ms de mediana | 100 ms |
| Cambio de año, trabajo de JavaScript | unos 20 ms | – |

- **El cambio de año tarda más que en el prototipo** en la simulación. Casi todo es dibujar sin tarjeta gráfica, y ahora hay además nombres, ríos y contornos de imperios. Falta medirlo en un móvil real.
- **Quedan 14 KB de JavaScript.** La ficha y la búsqueda tendrán que cargarse aparte.
- **El primer mapa con 4G lento** no se ha vuelto a medir.

### Con relieve y ciudades

El mismo día y en el mismo móvil simulado, con relieve y ciudades:

| | Con relieve | Con relieve y ciudades | Objetivo |
| --- | ---: | ---: | ---: |
| Primer mapa | 2,9 s | 2,7 s | 3 s |
| Cambio de año, mediana | 470 ms | 555 ms | 100 ms |

El relieve y las ciudades se cargan después del primer mapa, así que no lo retrasan. El cambio de año sí se alarga, y sigue pendiente medirlo en un móvil real.
