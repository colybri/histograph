# 0013. Los cambios se guardan como propuestas

- **Estado:** sustituido por el [0014](0014-own-data-model.md)
- **Fecha:** 2026-12-27

## Contexto

Los estados y sus fronteras salen de ficheros importados. Al importarlos de nuevo, sus tablas se vacían y se vuelven a llenar. Una corrección escrita en ellas desde el panel se perdería.

Además, un cambio debe pasar por una revisión, citar una fuente, dejar rastro de su autor y poder deshacerse. Los que lleguen por la API pública seguirán el mismo camino.

## Decisión

- Un cambio es una fila de `change`, con autor, fuente y situación: borrador, en revisión, publicado o rechazado. Lo que propone va en una tabla propia de su clase, como `change_territory` para las fronteras.
- Un cambio no toca las tablas del mapa hasta que se publica.
- Los cambios publicados se conservan. Después de cada importación se aplican otra vez, en el orden en que se publicaron.
- Unas fronteras publicadas sustituyen, en sus años, a las que tenía el estado. En los demás años quedan como estaban.
- Deshacer un cambio es retirarlo y volver a calcular el estado sin él.

## Alternativas

- **Escribir en las tablas del mapa con una columna de situación.** Hay menos tablas, pero cada importación tendría que distinguir lo suyo de lo corregido, y deshacer exigiría guardar también lo anterior.
- **Guardar cada cambio como JSON.** Sirve para cualquier clase, pero la base de datos no comprobaría ni las fechas ni la geometría.
- **Corregir los ficheros de `data/` en GitHub.** Ya da historial y revisión, pero exige saber usar Git y no permite dibujar.

## Consecuencias

Las correcciones sobreviven a una versión nueva de Cliopatria, y el historial sale de la misma tabla. A cambio, publicar es un paso más, que lee los cambios y rehace los estados afectados. Si una importación retira un estado que tenía cambios, esos cambios quedan sin aplicar y el panel lo avisa.
