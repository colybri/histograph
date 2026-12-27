# Prueba técnica: línea temporal

- **Fecha:** 2026-12-27
- **Pregunta:** ¿se puede mover la línea temporal por 1795-1945, el tramo con más cambios, dentro del [presupuesto de rendimiento](../architecture/README.md#presupuestos-de-rendimiento)?
- **Respuesta:** sí. Mario probó el prototipo y va muy bien, aunque no se anotaron cifras de su dispositivo. El primer mapa no cumple con 4G lento, y hay que vigilarlo en la fase 1.

## Qué se probó

Un prototipo con los territorios de Cliopatria en teselas por épocas, dibujado con MapLibre. Recorre de 3400 a. C. a 2024, con arrastre, reproducción y selección de territorios.

## Resultados

Medido en un móvil simulado, con el procesador 4 veces más lento y sin tarjeta gráfica:

| Medida | Resultado | Objetivo |
| --- | ---: | ---: |
| Cambio de año, trabajo del procesador | 5 a 9 ms | – |
| Cambio de año, total | 134 ms de mediana, 152 ms en el percentil 95 | 100 ms |
| Cambio de época ya precargada | 133 ms de mediana, 208 ms como máximo | 300 ms |
| Tesela de territorios más pesada, comprimida | 91 KB | 200 KB |
| JavaScript comprimido, sin React | 422 KB | 500 KB |
| Primer mapa, 4G normal (9 Mbps) | 2,4 s | 3 s |
| Primer mapa, 4G lento (1,6 Mbps) | 5,6 s | 3 s |

- **El cambio de año** supera el objetivo solo en la simulación: unos 128 de los 134 ms son dibujar sin tarjeta gráfica, que un móvil real sí tiene. Por eso se probó además en un dispositivo real.
- **El primer mapa** dio unos 4 s con 4G normal en una medida posterior, con y sin relieve. El prototipo ya cargaba las teselas de otra forma, y no se ha comprobado si esa es la causa. Hay que medirlo otra vez con el mapa definitivo.

## Para la fase 1

- **Mostrar y ocultar territorios con `feature-state`**, no cambiando el filtro de la capa, que cuesta unos 115 ms más en cada cambio de año.
- **Vigilar el JavaScript.** Quedan 78 KB para la interfaz, y React aún no está contado.
- **Cargar el relieve después del primer mapa.**
- **Medir en un móvil de gama media** y anotar las cifras, en cuanto haya una primera versión del mapa.
