# Prueba técnica: memoria del servidor

- **Fecha:** 2026-12-27
- **Pregunta:** ¿bastan 4 GB para la API, el worker y PostgreSQL?
- **Respuesta:** sí, de sobra hasta la fase 5. En el peor momento usaron 0,66 GB, y todo funcionó también con un límite de 1 GB.

## Resultado

El peor momento junta en el mismo servidor la generación de todas las teselas, 40 clientes que consultan la API sin pausa y tres copias de seguridad seguidas.

| | Datos actuales | Cinco veces más datos | Cinco veces, con límite de 1 GB |
| --- | ---: | ---: | ---: |
| Territorios | 12 869 | 64 345 | 64 345 |
| **Memoria máxima del conjunto** | **460 MB** | **657 MB** | **607 MB** |
| Base de datos | 148 MB | 342 MB | 340 MB |
| Worker, con tippecanoe | 140 MB | 232 MB | 221 MB |
| API | 206 MB | 199 MB | 152 MB |
| Generar las 35 épocas | 44 s | 159 s | 159 s |
| Generar la época más lenta | 3,3 s | 19,4 s | 20,2 s |
| Consultas por segundo | 745 | 139 | 165 |
| Percentil 95 de la API | 99 ms | 609 ms | 538 ms |
| Procesos detenidos por falta de memoria | 0 | 0 | 0 |

Las filas de cada componente son su propio máximo, que no siempre coincide en el tiempo con el del conjunto.

Importar Cliopatria entera tardó 10 s y el worker llegó a 237 MB. Los territorios ocupan 37 MB en la base de datos, y las teselas, 24 MB.

## Qué significa

- **Se puede empezar con el VPS-1 de 4 GB.** Reservando 0,5 GB para el sistema y 0,5 GB para la caché propia de PostgreSQL, queda más de la mitad libre.
- **Lo que se agota antes es el procesador, no la memoria.** Con cinco veces más datos y las teselas generándose, la API superó el objetivo de 300 ms. Son 40 clientes sin pausa, mucho más de lo previsto al lanzar. Si llega a pasar, el worker puede usar un solo núcleo.
- **Publicar un territorio cabe en el objetivo de 5 minutos.** Regenerar todas las épocas tarda menos que eso, y normalmente se regeneran solo las afectadas.
- **Neo4j sigue pidiendo el VPS-2.** Necesita al menos 2 GB más, y con 4 GB no quedaría margen.

## Cómo se midió

- Un grupo de contenedores limitado a 2 núcleos y 3,5 GB, sin intercambio a disco, que imita el VPS-1 descontando el sistema.
- PostgreSQL 18 con PostGIS 3.7, con `shared_buffers` de 512 MB y 50 conexiones como máximo. Node.js 26 y tippecanoe 2.82.0 con dos hilos.
- Cliopatria del 24 de noviembre de 2026, solo registros `POLITY`. Para multiplicar los datos se repitió cada territorio cinco veces.
- Épocas de hasta 600 registros y zoom de 0 a 6, sin descartar polígonos, como en el [ADR 0004](../adr/0004-tiles-by-epoch.md).
- Consultas: 60 % fichas con su geometría, 25 % búsquedas y 15 % listas de un año.
- Memoria que el sistema no puede recuperar, medida cada 0,1 s. No incluye la caché de ficheros, que se libera cuando hace falta.

## Límites de la prueba

- El importador, el generador y las consultas son prototipos. Hay que repetir la medida cuando existan los definitivos.
- Los núcleos eran de un Xeon a 2,1 GHz. Los de OVHcloud pueden dar tiempos distintos, aunque la memoria debería ser parecida.
- No incluye la wiki de la fase 3, que añade un proceso de Node.js.
