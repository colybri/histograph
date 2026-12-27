# 0004. Teselas estáticas de territorios, divididas por épocas

- **Estado:** aceptado
- **Fecha:** 2026-12-27

## Contexto

Un mapa normal cambia con el espacio. Este cambia también con el tiempo: la fuente principal tiene 12 869 versiones de territorios. Si todas viajan juntas, el navegador descarga seis mil años para dibujar uno.

Lo medimos con Cliopatria y tippecanoe, de zoom 0 a 6 y sin descartar polígonos:

| | Un solo fichero | 34 épocas |
| --- | --- | --- |
| Tamaño total | 17,5 MB | unos 24 MB |
| Tesela más pesada, comprimida | 1685 KB | 147 KB |
| La misma, descomprimida | 6,7 MB | 0,7 MB |
| Generarlo todo, con 4 núcleos | – | 26 s |

## Decisión

- Los territorios se publican como PMTiles estáticos, un fichero por época.
- Las épocas tienen duración variable: 500 años en la Antigüedad y desde 10 en el siglo XIX. Cada una contiene como máximo unos 600 registros.
- Junto a las teselas de cada época viaja un índice con el nombre y los años de cada territorio. El navegador enciende y apaga polígonos con él, que es [más rápido que filtrar](../trials/timeline.md). Mover la línea temporal dentro de una época no usa la red.
- Un manifiesto enumera las épocas y sus ficheros. Los ficheros llevan un hash en el nombre y nunca se modifican.
- Las campañas y batallas van en capas aparte del mismo mapa, con sus propios datos, así que no obligan a regenerar los territorios.
- Al publicar un cambio, el worker regenera solo las épocas afectadas.

## Alternativas

- **Teselas generadas por PostGIS en cada petición.** Los cambios se verían al instante, pero cada visita cargaría el servidor. Queda como opción para la vista previa del panel.
- **Un fichero por año.** Son más de 6000 ficheros y una descarga en cada paso de la línea temporal.
- **Enviar GeoJSON.** El fichero completo pesa 177 MB.

## Consecuencias

Servir el mapa cuesta casi nada y sobrevive a una caída del servidor. A cambio, lo que se publica tarda unos minutos en verse en el mapa, y un territorio que dura mucho se repite en varias épocas.

Las cifras son de una máquina de prueba con 4 núcleos. El servidor real será más lento, y se mide en la fase 0.
