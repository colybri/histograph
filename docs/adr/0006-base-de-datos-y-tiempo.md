# 0006. PostgreSQL con PostGIS y el tiempo como intervalos

- **Estado:** propuesto
- **Fecha:** 2026-12-27

## Contexto

Hay que guardar geometrías, relaciones entre entidades, genealogías, textos y fechas desde 4000 a. C., con dudas y versiones discrepantes. Mantener varias bases de datos encarece el alojamiento y la operación.

## Decisión

- Una sola base de datos: PostgreSQL 18 con PostGIS 3.7.
- Los periodos se guardan como `daterange`, con la precisión y la fecha original al lado.
- Una restricción de exclusión impide que una entidad tenga dos territorios publicados a la vez.
- La búsqueda usa el texto completo de PostgreSQL, y la cola de trabajos usa pg-boss sobre la misma base.
- El acceso desde el código se hace con Kysely y migraciones en SQL.

El detalle está en el [modelo de datos](../arquitectura/modelo-datos.md).

## Alternativas

- **PostgreSQL 19.** Salió el 19 de noviembre de 2026. La [imagen oficial de PostGIS](https://github.com/postgis/docker-postgis) recomienda la 18 en producción hasta que la 19 madure.
- **Neo4j para las genealogías.** Sería cómodo para recorrer grafos, pero añade otra base que mantener y sincronizar. Unos miles de familias caben en SQL recursivo.
- **Años como números enteros.** Es más simple, pero no sirve para batallas y campañas, que necesitan meses y días.
- **Prisma.** Es popular, pero las geometrías, los intervalos y las restricciones de exclusión quedarían fuera de su modelo.
- **Elasticsearch y Redis.** No hacen falta con este volumen.

## Consecuencias

Hay una sola copia de seguridad y una sola tecnología que conocer. JavaScript no interpreta bien las fechas anteriores a Cristo que devuelve la base, así que la conversión se concentra en un único paquete con muchas pruebas.

Se revisará si las consultas genealógicas superan los 300 ms del presupuesto.
