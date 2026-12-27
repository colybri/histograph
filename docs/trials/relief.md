# Prueba técnica: relieve

- **Fecha:** 2026-12-27
- **Preguntas:** ¿cuánto ocupa el relieve de zoom 0 a 8? ¿Permiten las licencias de sus fuentes usarlo?
- **Respuesta:** ocupa 3,21 GB, o unos 1,9 GB redondeando alturas. Las licencias revisadas permiten usarlo citando las fuentes. La de Japón pide además un permiso y mostrar su número de aprobación.

## Tamaño

Medido en el índice del fichero mundial de [Mapterhorn](https://source.coop/mapterhorn/mapterhorn) del 22 de octubre de 2026. Son tamaños exactos, no estimaciones.

| Zoom | Teselas | Tamaño | Acumulado | Media por tesela |
| ---: | ---: | ---: | ---: | ---: |
| 0-4 | 299 | 24 MB | 24 MB | 80 KB |
| 5 | 698 | 58 MB | 82 MB | 83 KB |
| 6 | 2357 | 196 MB | 278 MB | 83 KB |
| 7 | 8325 | 670 MB | 948 MB | 81 KB |
| **8** | 30 620 | 2260 MB | **3208 MB** | 74 KB |
| 9 | 116 253 | 7312 MB | 10 520 MB | 63 KB |
| 10 | 449 073 | 21 822 MB | 32 342 MB | 49 KB |

- Confirma los 3 a 4 GB del [ADR 0005](../adr/0005-relief-and-zoom.md) y su zoom máximo de 8. El nivel 9 triplicaría el tamaño.
- Las teselas de zoom 0 a 8 son los primeros 3,21 GB del fichero, así que basta con descargar ese tramo, sin herramientas especiales.

## Aligerarlo

Cada tesela pesa casi tanto como la de territorios, y un móvil pide varias. La altura guarda un metro de precisión, mucho más de lo que se distingue en un mapa del mundo. Redondearla reduce el peso:

| Zoom | Original | A 4 m | A 8 m | A 16 m | A 32 m |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 2 | 91 KB | 65 KB | 53 KB | 42 KB | 33 KB |
| 4 | 67 KB | 47 KB | 37 KB | 29 KB | 22 KB |
| 6 | 87 KB | 57 KB | 45 KB | 34 KB | 25 KB |
| 8 | 67 KB | 39 KB | 28 KB | 20 KB | 14 KB |

Medias de 40 teselas al azar por nivel, y de las 16 que hay en el nivel 2, en WebP sin pérdida.

**Propuesta para la fase 1:** 32 m hasta el zoom 3, 16 m en 4 y 5, 8 m en 6, y 4 m en 7 y 8. Quedaría en unos 1,9 GB, una estimación a partir de esas muestras. De zoom 0 a 4 ya se ha probado en un prototipo, y las cordilleras se ven bien. De 5 a 8 hay que mirar que no aparezcan escalones en las llanuras.

El relieve debe cargarse después del primer mapa, para no retrasarlo.

## Licencias

Se revisó el [catálogo de fuentes](https://github.com/mapterhorn/mapterhorn/tree/main/source-catalog) de Mapterhorn. A zoom bajo se mezclan todas, así que hay que cumplirlas todas.

| Licencia | Obliga a |
| --- | --- |
| Dominio público y CC0 | Nada |
| CC BY, licencias abiertas de Francia, Alemania, Reino Unido y Canadá, y otras nacionales equivalentes | Citar la fuente |
| Copernicus GLO-30, la base mundial | Mostrar su aviso y su exención de responsabilidad |
| Instituto Geográfico de Japón | Mostrar la fuente y el número de aprobación |

- **Ninguna declara que prohíba el uso comercial ni que obligue a compartir igual.** Mapterhorn excluye por norma las que lo hacen.
- **Japón.** Los datos se usan con la aprobación `R 8JHs 131`, concedida a Mapterhorn. Según las [preguntas frecuentes del instituto](https://www.gsi.go.jp/LAW/2930-qa.html), quien reutiliza un producto con aprobación de uso no necesita otra, pero sí el permiso de quien la obtuvo, y el número debe verse en pantalla. Hay que confirmarlo con Mapterhorn antes de publicar la web. Si no fuera posible, esas teselas se generarían solo con GLO-30.
- **En la web:** un enlace a la [lista de Mapterhorn](https://mapterhorn.com/attribution) en el mapa, y una página propia con los avisos de Copernicus y Japón.

Es una revisión de los nombres y condiciones que publica el catálogo, no un dictamen legal, y no se ha leído cada licencia nacional completa.

## Alternativa

[AWS Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) sigue disponible y es accesible, pero no hace falta: Mapterhorn cumple.
