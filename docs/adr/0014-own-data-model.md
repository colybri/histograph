# 0014. Modelo de datos propio, con una sola importación

- **Estado:** aceptado. Sustituye al [0013](0013-changes-as-proposals.md) y cambia un punto del [0009](0009-data-sources.md)
- **Fecha:** 2026-12-27

## Contexto

Hasta ahora la verdad es el fichero importado: las tablas del mapa se vacían y se llenan en cada importación, y los cambios del panel se aplican otra vez encima. Por eso no se puede editar todo. El nombre de un estado importado, por ejemplo, no se cambia desde el panel.

Además, la fuente mezcla cosas distintas. Trata como estados lo que son regiones, etapas o dinastías, y nada permite reordenarlo. Las personas, las casas y los cargos no saldrán de ella.

## Decisión

- El proyecto tiene su propio [modelo conceptual](../architecture/domain-model.md): estados con etapas, regiones, lugares, topónimos y etnónimos, rutas, sucesos, personas, casas y cargos.
- Cliopatria se importa **una sola vez**, para llenar una base vacía. Desde entonces manda nuestra base de datos.
- Todo dato se edita desde el panel, venga de donde venga: también los nombres, los colores, las zonas en disputa y la clase de cada entidad.
- Un cambio sigue siendo una propuesta con autor, fuente y revisión, y no toca los datos publicados hasta que se aprueba.
- Publicar un cambio crea una versión nueva de cada dato que toca, y guarda la anterior. Todo se publica en una transacción, o nada.
- Deshacer es volver a la versión anterior. Si un cambio posterior tocó el mismo dato, el panel lo avisa y no lo pisa.
- Una versión nueva de Cliopatria no entra sola. Se compara con nuestros datos, y cada diferencia se acepta o se rechaza como un cambio más. Esa herramienta se hará cuando haga falta.

## Alternativas

- **Seguir con el ADR 0013.** Recibe versiones nuevas de la fuente sin esfuerzo. A cambio, limita lo que se puede editar, y cada publicación rehace el trabajo de las anteriores.
- **Empezar con la base vacía.** El modelo saldría limpio, pero se perderían 12.869 fronteras con su fuente.

## Consecuencias

- Los casos que la fuente no recoge, como las satrapías aqueménidas o los condados franceses antes de 990, se resuelven desde el panel, sin tocar el código.
- Las copias de seguridad pasan a ser imprescindibles, porque el mapa ya no se puede rehacer desde el fichero original.
- Hay que rehacer la parte que publica y deshace los cambios. Se conservan el panel, la revisión, la API, la carga de ficheros y la generación del mapa.
- Después de importar hay que ordenar los datos: decir qué es estado, región o etapa, y fundir los duplicados.
- Mientras no se programe, el código sigue funcionando como dice el [modelo de datos](../architecture/data-model.md).
