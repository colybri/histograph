# 0015. PostgreSQL manda, y Neo4j se actualiza a la vez

- **Estado:** aceptado. Cambia el papel de Neo4j en el [0006](0006-databases-and-time.md)
- **Fecha:** 2026-12-27

## Contexto

El ADR 0006 dejó Neo4j como copia de las genealogías, actualizada después de publicar. El [modelo propio](0014-own-data-model.md) relaciona muchas más cosas: regiones con estados, cargos con personas o sucesos con lugares. Hay que decidir dónde viven esas relaciones y cómo se mantienen iguales las dos bases.

Un solo cambio puede tocar relaciones y fronteras. Si una región pasa de un estado a otro, cambian su vínculo y las fronteras de los dos estados.

## Decisión

### Qué guarda cada base

| | PostgreSQL | Neo4j |
| --- | --- | --- |
| Entidades | Todas, con sus nombres, fronteras y versiones | Un nodo por entidad publicada, con su identificador, clase, nombre y años |
| Relaciones | Todas, con clase, años, fuente, certeza, versiones y autor | Una arista por relación publicada, con su identificador, clase y años |
| Para qué se usa | Editar, revisar, generar el mapa y mostrar las fichas | Recorrer el grafo: genealogías, afinidad entre casas y caminos entre entidades |

PostgreSQL es la fuente de verdad. Neo4j no guarda fronteras, borradores ni fuentes.

### Cómo se publica un cambio

1. El worker abre una transacción en cada base y escribe en las dos sin confirmar.
2. Si Neo4j falla, se deshace la de PostgreSQL. El cambio queda sin publicar, con su motivo, y se puede reintentar.
3. Si todo va bien, se confirma Neo4j y después PostgreSQL.

Neo4j guarda el identificador del último cambio que recibió. Si una caída entre las dos confirmaciones lo deja por delante, el worker lo detecta al arrancar y lo rehace desde PostgreSQL.

Nadie más escribe en Neo4j. Se incorpora con las genealogías, en la fase 5, y ese día se llena desde PostgreSQL. Hasta entonces se publica solo en PostgreSQL.

## Alternativas

- **Entidades y relaciones solo en Neo4j, y fronteras en PostgreSQL.** El grafo sería el centro del modelo. Pero generar el mapa obligaría a cruzar las dos bases, porque el color de una región depende de su vínculo. También habría que restaurar dos copias de seguridad en el mismo punto. Y una arista no puede apuntar a una fuente, así que cada relación tendría que ser un nodo.
- **Actualizar Neo4j después de publicar,** como decía el ADR 0006. Se podría publicar con Neo4j parado, pero la ficha y el grafo no coincidirían durante unos instantes.
- **Solo PostgreSQL.** Sabe recorrer relaciones en cadena, pero las consultas de genealogías profundas y de afinidad se complican.

## Consecuencias

- Un cambio publicado está en las dos bases, y solo una caída entre las dos confirmaciones puede descuadrarlas.
- Desde la fase 5, si Neo4j está parado no se puede publicar. Sí se pueden guardar borradores y revisar.
- Neo4j no necesita copia de seguridad, porque se rehace entero.
- Hay que probar tres casos: que un fallo de Neo4j deshace el cambio, que una caída entre confirmaciones se corrige, y que rehacer el grafo da el mismo resultado.
- Hasta la fase 5 el servidor no necesita los 2 GB de memoria que pide Neo4j.
