# 0006. PostgreSQL con PostGIS, y Neo4j para las genealogías

- **Estado:** aceptado. El [0015](0015-graph-in-step.md) cambia el papel de Neo4j
- **Fecha:** 2026-12-27

## Contexto

Hay que guardar geometrías, relaciones entre entidades, textos y fechas desde 4000 a. C., con dudas y versiones discrepantes. Además, las genealogías piden recorrer parentescos de longitud variable y medir la afinidad entre casas, que es el terreno natural de una base de datos de grafos.

La propuesta inicial era usar solo PostgreSQL. Mario eligió añadir Neo4j para las genealogías.

## Decisión

### PostgreSQL 18 con PostGIS 3.7, fuente de verdad

- Guarda todas las entidades, territorios, relaciones y citas, incluidos los parentescos.
- Los periodos se guardan como `daterange`, con la precisión y la fecha original al lado.
- Una restricción de exclusión impide que una entidad tenga dos territorios publicados a la vez.
- La búsqueda usa el texto completo de PostgreSQL, y la cola de trabajos usa pg-boss sobre la misma base.
- El acceso desde el código se hace con Kysely y migraciones en SQL.

### Neo4j Community, copia para recorrer genealogías

- Contiene personas, casas y parentescos ya publicados. Se usa solo para leer: árboles, caminos entre dos personas y afinidad entre casas.
- El worker la actualiza al publicar un cambio. También puede regenerarla entera desde PostgreSQL.
- Se incorpora en la fase 5. Hasta entonces no se instala, ni en local ni en producción.

Si las dos bases discrepan, manda PostgreSQL. El detalle está en el [modelo de datos](../architecture/data-model.md).

## Alternativas

- **Solo PostgreSQL.** Es más simple de operar, y el SQL recursivo basta para árboles de tamaño moderado. Se descarta a favor de unas consultas de grafo más naturales.
- **Neo4j como fuente de verdad de las genealogías.** Las citas, el historial y los permisos quedarían repartidos entre dos bases, y haría falta una segunda copia de seguridad.
- **PostgreSQL 19.** Salió el 19 de noviembre de 2026. La [imagen oficial de PostGIS](https://github.com/postgis/docker-postgis) recomienda la 18 en producción hasta que la 19 madure.
- **Años como números enteros.** No sirven para batallas y campañas, que necesitan meses y días.
- **Prisma.** Las geometrías, los intervalos y las restricciones de exclusión quedarían fuera de su modelo.
- **Elasticsearch y Redis.** No hacen falta con este volumen.

## Consecuencias

- Las consultas genealógicas se escriben de forma directa, y la medida de afinidad se puede calcular sobre el grafo.
- Hay dos tecnologías que conocer y una sincronización que probar. Un cambio de parentesco tarda unos instantes en verse en el árbol.
- Neo4j pide al menos 2 GB de memoria, y eso cuenta al elegir la [plataforma](0010-cloud-platform.md).
- La edición Community solo admite copias con la base parada. No importa, porque su contenido se regenera.
- La conversión de fechas anteriores a Cristo se concentra en un único paquete con muchas pruebas, porque JavaScript no interpreta bien las que devuelve PostgreSQL.
