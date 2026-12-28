# Fuentes de datos

Comprobado el 27 de diciembre de 2026. La elección se justifica en el [ADR 0009](../adr/0009-data-sources.md).

## Resumen

| Fuente | Uso | Licencia | Decisión |
| --- | --- | --- | --- |
| [Cliopatria](https://github.com/Seshat-Global-History-Databank/cliopatria) | Territorios, 3400 a. C. – 2024 | CC BY 4.0 | Fuente principal |
| [Mapterhorn](https://source.coop/mapterhorn/mapterhorn) | Relieve, con las alturas redondeadas, y terreno de cada batalla | Suma de fuentes abiertas, [ya revisadas](../trials/relief.md) | Adoptada. Falta confirmar el permiso para los datos de Japón |
| [Natural Earth](https://www.naturalearthdata.com/) | Mares, ríos y lagos, sin los embalses modernos | Dominio público | Adoptada |
| [Pleiades](https://pleiades.stoa.org/) | Desde cuándo hay restos en las ciudades antiguas | CC BY 3.0 | Adoptada |
| [Wikidata](https://www.wikidata.org/) | Nombres en español, ciudades y capitales. Más adelante, batallas y personas | CC0 | Adoptada |
| [OpenHistoricalMap](https://wiki.openstreetmap.org/wiki/OpenHistoricalMap/License) | Fronteras de detalle | CC0, con excepciones etiquetadas y costas derivadas de OSM | Complemento, caso a caso |
| [Población urbana histórica](https://doi.org/10.1038/sdata.2016.34), de Reba, Reitsma y Seto | Población de las ciudades, 3700 a. C. – 2000 | Sin declarar en los ficheros | No se importa mientras no se aclare la licencia |
| [historical-basemaps](https://github.com/aourednik/historical-basemaps) | Culturas desde 123 000 a. C. | GPL-3.0 | Solo consulta |

## Cliopatria: qué contiene realmente

Análisis del fichero publicado el 24 de noviembre de 2026 (177 MB):

- 13 246 registros: 12 869 de tipo `POLITY` y 377 de tipo `RELATION`.
- 1594 nombres distintos y 3,9 millones de vértices.
- Todos los registros `POLITY` traen identificador de Wikidata.
- Ninguna entidad se solapa consigo misma en el tiempo.

Entidades presentes en cada año:

| Año | Entidades | | Año | Entidades |
| --- | --- | --- | --- | --- |
| 4000 a. C. | 0 | | 1000 | 131 |
| 3400 a. C. | 1 | | 1500 | 136 |
| 3000 a. C. | 4 | | 1800 | 128 |
| 2000 a. C. | 5 | | 1900 | 93 |
| 1000 a. C. | 12 | | 2000 | 191 |
| 500 a. C. | 47 | | 2024 | 196 |
| 500 | 56 | | | |

### Lo que hay que tener en cuenta

- **Cobertura antigua escasa.** El tramo de 4000 a 1000 a. C. se completa con [aportaciones propias](#aportaciones-propias).
- **Fronteras aproximadas.** Según [el artículo que lo describe](https://pmc.ncbi.nlm.nih.gov/articles/PMC11822181/), los polígonos se suavizaron a 0,07° (unos 8 km en el ecuador), la incertidumbre no está codificada y en general solo se incluyen entidades de al menos 5000 km² y 50 años. Es adecuado para ver el mundo o una región, no una comarca.
- **Cuáles son fiables.** Al importar, las fronteras terrestres desde 1800 se comparan con las internacionales de hoy, según Natural Earth. Si al menos el 70 % coincide con un margen de 0,12° (unos 13 km), el territorio pasa de `approximate` a `moderate` y cita la comparación. Son 1395 de 12869. El mapa las dibuja nítidas y las demás, difusas. Tiene tres límites: una frontera histórica bien documentada que ya no existe sigue como aproximada, las islas sin frontera terrestre también, y se valora el territorio entero, no cada tramo.
- **Relaciones duplicadas.** Los registros `RELATION` repiten la superficie de sus miembros. Se importan como relaciones entre entidades y no se dibujan, para no pintar dos veces el mismo suelo.
- **Año cero.** Cinco registros terminan en el año 0, que no existe en el calendario histórico. En los cinco, el siguiente empieza en 1 d. C., así que se leen como 1 a. C.
- **Imperios compuestos.** 1365 registros `POLITY`, con el nombre entre paréntesis, son la suma de otros: `(British Empire)` repite el suelo de sus colonias. Se ha comprobado en todos ellos que sus miembros los cubren por completo. El mapa pinta los miembros con el color del imperio, y del imperio solo el contorno y el nombre.
- **Grupos que no son un estado.** Diez de esos nombres, como `(Warring States China)` o `(Taifas of Iberia)`, agrupan estados independientes. Se guardan como grupo y cada miembro conserva su color.
- **Homónimos.** Seis nombres designan estados distintos en épocas distintas, como Wei. Se separan al importar.
- **Una sola versión.** Los autores avisan de que recoge una interpretación posible. El modelo de datos admite hipótesis alternativas.

Las decisiones sobre grupos y homónimos están en [`data/cliopatria.json`](../../data/cliopatria.json), donde se pueden corregir.

## Cuándo se leen estos ficheros

Los ficheros de `data/` se importan **una sola vez**, con el primer `make seed`. Desde entonces los datos están en nuestra base y se cambian desde el panel, como dice el [ADR 0014](../adr/0014-own-data-model.md). En local, para que se note un cambio en los ficheros hay que borrar los datos con `make reset` y volver a importar.

## Ordenar los estados importados

Cliopatria reparte algunos estados en varios, uno por régimen, y repite otros con el núcleo de un reino aparte. [`data/arrangement.json`](../../data/arrangement.json) recoge lo que se decidió sobre ellos el 28 de diciembre de 2026:

- `merges`: 85 estados que eran varios. Otros 167 salen del mapa, y sus nombres pasan a ser etapas del que queda. `name` y `englishName` son su nombre general, que no hace falta si ya lo es el último.
- `regionMerges`: los once núcleos de Francia, que son una sola región.
- `regions`: los 41 que son regiones y no estados. Son veinte núcleos, contando el de Francia, y los 21 condados franceses e ingleses.

`make arrange email=tu@correo` lo publica en nombre de un administrador, como cambios suyos. Cada unión se puede deshacer desde el panel. Hay que ejecutarlo una vez en cada base, y si se repite solo hace lo que falte.

Las uniones son criterio del proyecto, y ningún historiador las ha revisado. Cada una cita el artículo de Wikipedia que cuenta esa historia. Se ha comprobado que el artículo existe, no lo que dice.

## Nombres en español

Cliopatria trae los nombres en inglés. [`data/names-es.json`](../../data/names-es.json) los traduce en dos bloques:

- `wikidata`: el nombre en español de Wikidata, cuando el identificador que da Cliopatria designa de verdad a ese estado. Se comprueba comparando el nombre inglés, sus alias y el título de Wikipedia, porque a veces apunta a otra cosa, como una persona o un periodo.
- `project`: los traducidos por el proyecto, donde Wikidata no tiene nombre o el suyo no sirve para un mapa. Tienen prioridad.

**Para corregir un nombre**, se añade a `project` antes de importar. Los que falten salen en inglés, y `make seed` los enumera.

## Ciudades

[`data/cities.json`](../../data/cities.json) reúne 3592 ciudades. Son las capitales que Wikidata da a los estados del mapa y las ciudades descritas en al menos 50 idiomas de Wikipedia, o en 80 u 85 cuando Wikidata solo las clasifica como municipio.

**La primera fecha** es la primera que se conoce, no siempre la de su fundación. La ficha dice de qué tipo es y enlaza su fuente:

| `since` | Qué significa | Fuente | Ciudades |
| --- | --- | --- | ---: |
| `founded` | Se fundó | Wikidata, P571 | 1729 |
| `recorded` | Se menciona por primera vez | Wikidata, P1249 | 235 |
| `occupied` | Empieza un periodo con restos | Pleiades | 494 |
| `person` | Nació o murió allí la tercera persona más antigua que se conoce. La tercera, para que un error suelto no cuente | Wikidata, P19 y P20 | 1038 |
| `capital` | Ya era la capital de un estado | Wikidata, P36 y P1376 | 96 |

Las fechas prehistóricas de Pleiades no se usan: que hubiera gente en el Paleolítico no hace una ciudad. Las ruinas desaparecen al acabar su último periodo conocido. Unas 170 ciudades sin ninguna fecha se quedaron fuera, y también algunas ruinas importantes sin fecha final, como Tikal o Copán.

**El estado de cada año** no viene en ninguna fuente. Se deduce al importar: es el que rodea la ciudad según las fronteras de ese año, o el más cercano a menos de 20 km si ninguno la rodea, porque muchos puertos quedan fuera de las costas simplificadas. Cita la fuente de esas fronteras.

- **Límite:** cerca de una frontera puede fallar, porque estas se desvían unos kilómetros. Se comparó el estado actual de cada ciudad con el país que da Wikidata, y las que no coincidían por esa causa se corrigieron. En otras épocas no hay con qué compararlas todas.
- **Para corregir una**, se añade a `corrections` con su ciudad, el estado, los años y la fuente, antes de importar. Después se corrige desde el panel, con un cambio de relación. Con `null` como estado, la ciudad se queda sin ninguno en esos años.

**Las capitales** salen de Wikidata, y solo cuentan mientras la ciudad estaba en ese estado. Cuando Wikidata da varias capitales a un estado sin decir de cuándo es cada una, no se elige ninguna.

**Los nombres de otra época**, como Bizancio o Leningrado, están en `names`, con sus años. Son una treintena: unos vienen de Wikidata y otros los ha escrito el proyecto. Ningún historiador los ha revisado.

**Falta la población histórica.** Hasta entonces, el mapa enseña antes las capitales y las ciudades más conocidas hoy, que no siempre eran las mayores de su época.

## Aportaciones propias

[`data/contributions.json`](../../data/contributions.json) añade 12 estados y culturas anteriores a 1000 a. C. que faltaban en Cliopatria: las ciudades del período de Uruk, Caral, Nagada III, Liangzhu, Ebla, Mari, la tercera dinastía de Ur, Yamhad, Kerma, Dilmún, Arzawa y los olmecas, que Cliopatria solo tenía desde 650 a. C.

- **La extensión es un cálculo, no una frontera.** Nadie conoce sus límites. Cada uno es el terreno alrededor de los lugares que nombra su fuente, hasta los kilómetros que dice `km`, sin el mar ni lo que ya ocupa otro estado del mapa. Si la fuente solo da la capital, es un círculo. En Kerma es una franja a lo largo del Nilo.
- **Las fuentes** son un artículo de Wikipedia, para las fechas y los lugares, y Wikidata, para las coordenadas. Se toman los hechos, no el texto. La ficha cita las dos. Conviene sustituir Wikipedia por la bibliografía especializada.
- **La cronología** es la media en Mesopotamia.
- **`over`** retira del mapa lo que dice Cliopatria mientras dura la aportación. Solo lo usa la tercera dinastía de Ur, sobre las ciudades sumerias, Acad y los guti, que Cliopatria alarga hasta 2100 y 2000 a. C. Lo retirado queda en la base de datos como la hipótesis `main-source`.
- **Se han quedado fuera** Isin, Larsa y Eshnunna, que Cliopatria reúne en las ciudades-Estado sumerias, y Ugarit y Kizzuwatna, casi siempre bajo hititas o egipcios. Tampoco están todavía otras culturas, como Oxus o Longshan.

**Para añadir o corregir un estado**, se cambia el fichero con sus lugares y su artículo antes de importar. Después se dibuja desde el panel.

## Zonas en disputa

[`data/disputes.json`](../../data/disputes.json) reúne 47 zonas. La forma es la de [Natural Earth](https://www.naturalearthdata.com/), que solo describe el presente y no da fechas. Los años y las partes salen del artículo de Wikipedia que enlaza cada una, de donde se toman los hechos y no el texto.

- **Cuáles están:** las que Natural Earth dibuja con más de 3 km², salvo las que siguen. No es una selección propia.
- **Cuáles faltan:** las que Natural Earth dibuja sin ser una reclamación entre estados (zonas desmilitarizadas, bases arrendadas) y las que no tienen todavía una fecha con fuente: Spratly, el rincón de Artigas, Junagadh, Bir Tawil, Sabah, los valles centrales entre India y China, Europa, Shebaa, Navaza, Juan de Nova, Wake, Tirán y Sanafir, Guantánamo, Šarengrad y los pasos de Om Parvat. Tampoco está Israel, que Natural Earth marca sin decir quién lo reclama.
- **El primer año** es el primero que documenta la fuente para la disputa entre esas partes, no siempre el origen del conflicto.
- **La forma no cambia con los años.** El Alto Karabaj tiene la de después de 2020, y Donetsk y Lugansk, la de antes de 2022. Zaporiyia y Jersón, que Rusia ocupa en parte desde ese año, no están en esta versión de Natural Earth.
- **Las disputas históricas** ya cerradas, como Alsacia, no están.

**Para corregir, añadir o quitar una**, se cambia el fichero con su enlace antes de importar. Después se hace desde el panel, y la ficha del mapa cita la fuente de ese cambio.

## Reglas para incorporar una fuente

1. Se registra con su versión, fecha de descarga, licencia y texto de atribución.
2. Solo se importan licencias compatibles con publicar los datos por la API: dominio público, CC0 y CC BY. Las que obligan a compartir igual (GPL, ODbL, CC BY-SA) requieren un ADR.
3. Cada dato importado conserva la referencia a su fuente y al lote con el que entró.
4. La importación solo llena una base vacía, y el mismo fichero produce el mismo resultado. Después manda nuestra base, y una versión nueva de la fuente no entra sola.
5. El mapa muestra siempre las atribuciones. Si el relieve deriva de Copernicus GLO-30, [su licencia](https://documentation.dataspace.copernicus.eu/APIs/SentinelHub/Data/DEM/resources/license/License-COPDEM-30.pdf) exige un aviso concreto y otro de exención de responsabilidad: están en `/fuentes`, junto al de Japón.
