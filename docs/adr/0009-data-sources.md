# 0009. Cliopatria como fuente principal de territorios

- **Estado:** aceptado. Desde el [0014](0014-own-data-model.md), se importa una sola vez
- **Fecha:** 2026-12-27

## Contexto

Dibujar a mano la historia política del mundo no es viable. Hace falta una base abierta que cubra el mundo y cuya licencia permita republicarla por la API.

## Decisión

- **Cliopatria** es la base de los territorios. Cubre de 3400 a. C. a 2024, tiene 1594 entidades y licencia CC BY 4.0.
- **Natural Earth** da las costas y los ríos, **Pleiades** los lugares antiguos y **Wikidata** los identificadores comunes.
- Las lagunas se completan con aportaciones propias citadas, empezando por el tramo de 4000 a 1000 a. C. y por lo mejor documentado. El mapa avisa donde faltan datos.
- Importar es un proceso repetible que respeta las correcciones manuales.

El análisis y las reglas están en [Fuentes de datos](../data/sources.md).

## Alternativas

- **historical-basemaps.** Cubre épocas anteriores e incluye culturas, pero son 54 instantáneas sueltas, sin continuidad entre ellas. Su licencia GPL-3.0 podría obligar a publicar los datos derivados bajo la misma licencia. Sirve como consulta.
- **OpenHistoricalMap.** Tiene más detalle local y licencia CC0 en su mayor parte. Lo escriben voluntarios y su cobertura es desigual. Puede completar zonas concretas.

## Consecuencias

La fase 1 empieza con datos de casi todo el periodo. El mapa estará casi vacío antes de 1000 a. C. hasta que se complete, y las fronteras son aproximadas, así que la interfaz debe decirlo. Hay que mostrar siempre la atribución.
