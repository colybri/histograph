# Proceso de calidad

La calidad tiene aquí dos caras: que el software funcione y que la historia que muestra sea fiable. Las dos se comprueban antes de fusionar un cambio. El motivo está en el [ADR 0011](../adr/0011-quality-process.md).

## Recorrido de un cambio

1. **Tarea.** Una incidencia describe el problema y cómo se sabrá que está resuelto.
2. **Rama corta** desde `main`, con un solo propósito.
3. **Pull request** que explica qué cambia y cómo se ha comprobado.
4. **Controles automáticos** en verde.
5. **Revisión.** Mario aprueba. Quien escribe el cambio, persona o IA, no se aprueba a sí mismo.
6. **Fusión** en un solo commit, con el título del pull request como mensaje, y despliegue automático.
7. **Comprobación** en producción. Si falla, primero se vuelve atrás y después se investiga.

`main` está siempre lista para desplegarse. Se protege en la fase 0: sin envíos directos y con los controles obligatorios.

## Cuándo está terminado un cambio

- Cumple el criterio de la tarea y tiene pruebas del comportamiento nuevo.
- Los errores corregidos tienen una prueba que fallaba antes.
- Funciona con teclado, en móvil y en escritorio.
- La documentación afectada está al día, y hay un ADR si cambia una decisión.
- Los datos nuevos tienen fuente y licencia.
- Las migraciones se pueden aplicar sin parar el servicio.

## Controles automáticos

| Control | Herramienta | Bloquea la fusión |
| --- | --- | --- |
| Formato y estilo | Biome | Sí |
| Mensajes de commit | commitlint, con [estas reglas](commits.md) | Sí |
| Tipos | TypeScript en modo estricto | Sí |
| Límites entre módulos | dependency-cruiser | Sí |
| Pruebas unitarias | Vitest | Sí |
| Integración con la base de datos real | Vitest y Testcontainers, con la misma imagen de PostGIS que producción | Sí |
| Contrato de la API | GraphQL Inspector compara el esquema con el publicado | Sí, si rompe compatibilidad |
| Recorridos completos | Playwright | Sí |
| Aspecto del mapa | Capturas de Playwright en años y zonas fijos | Sí |
| Accesibilidad | axe | Sí |
| Rendimiento | Lighthouse CI y tamaño de teselas | Sí, si supera el presupuesto |
| Calidad de los datos | Reglas propias, descritas abajo | Sí |
| Dependencias y secretos | Dependabot, CodeQL y escaneo de secretos de GitHub | Sí, si es grave |
| Documentación | markdownlint y comprobación de enlaces | Sí |

La calidad de los datos y el tamaño de las teselas se comprueban al ejecutar `make seed`, que la integración continua repite cuando cambia algo que les afecta. El aspecto del mapa se compara después, sobre esos mismos datos.

El relieve de la integración continua llega solo al zoom 4, para no descargar gigabytes en cada cambio.

Lighthouse mide la página sin las teselas, que no existen en ese control. La velocidad del mapa ya dibujado se mide aparte, porque los servidores de integración no tienen tarjeta gráfica y darían cifras engañosas. La última medida está en la [prueba de la línea temporal](../trials/timeline.md#el-mapa-de-la-fase-1).

El control del entorno local es el más lento, así que no repite lo que no ha cambiado:

- **La base importada, con su mapa, se guarda entre ejecuciones.** Si cambia la importación (los datos, el código que los lee o las imágenes), se importa desde cero. Si solo cambian las migraciones, el resto del worker o las dependencias, se parte de la base guardada de `main`: se le aplican las migraciones nuevas y se vuelve a publicar el mapa. Las dos listas están en [`data-keys.sh`](../../docker/ci/data-keys.sh), y hay que ampliarlas si la importación empieza a depender de otra cosa.
- **Un pull request solo de documentación se lo salta.** El ensayo de despliegue se hace cuando cambian las imágenes, las dependencias, las migraciones o el propio despliegue.
- **En `main` se hace siempre todo**, y la importación, desde cero. Un fallo que un pull request no haya visto aparece ahí, antes de desplegar.
- **Los recorridos usan la web y el panel compilados**, como los reciben los visitantes. `make test` comprueba antes que los de desarrollo responden.
- **Los recorridos de escritorio y los de móvil corren en máquinas distintas**, a la vez. Lo que no depende de la pantalla, como `make test`, se hace solo en la de escritorio.
- **Un recorrido no repite lo que ya hace otro.** Antes de añadir uno, conviene ver si basta con una comprobación más en uno que ya pase por ahí.

Objetivo: menos de 10 minutos en total. Las máquinas de GitHub no son todas iguales, y en las lentas las pruebas tardan un 50 % más, así que el límite está en 15. Si se supera el objetivo de forma habitual, se reparte en paralelo antes que quitar pruebas.

## Qué se prueba y dónde

| Nivel | Qué cubre |
| --- | --- |
| Unitarias | Fechas y calendarios, reglas de relaciones, permisos. Cobertura mínima del 90 % en `packages/domain` |
| Integración | Consultas espaciales y temporales, migraciones, importaciones, generación de teselas y, desde la fase 5, sincronización con Neo4j |
| Contrato | Que el esquema GraphQL no rompe a quien lo usa y que los límites de coste funcionan |
| Recorridos | Pocos y esenciales: mover el tiempo, buscar, abrir una ficha, publicar un territorio |

Fuera de `domain` no hay un porcentaje obligatorio de cobertura. Se revisa que lo importante esté probado. Una prueba inestable se arregla o se elimina con motivo escrito, y nunca se reintenta hasta que pase.

## Calidad de los datos históricos

### Reglas automáticas

- Geometría válida, dentro del planeta y con superficie razonable para su tipo.
- Fecha de inicio anterior a la de fin, y sin solapes de una entidad consigo misma.
- Cita y licencia presentes.
- Relaciones coherentes: nadie es hijo de alguien nacido después.
- Avisos, sin bloqueo, por cambios bruscos de superficie, huecos en el tiempo o solapes entre entidades distintas.

### Casos de referencia

Una lista breve de hechos bien documentados se comprueba en cada importación. Por ejemplo, que el Imperio romano incluye Egipto en el año 100. La lista está en [`data/reference-cases.json`](../../data/reference-cases.json) y se amplía con cada error que aparezca. Un lugar puede quedar hasta 8 km fuera, que es la precisión de las fronteras.

### Revisión humana

- Lo que llega por la API queda en revisión, salvo que la clave sea de confianza.
- Si dos fuentes serias discrepan, se guardan ambas como hipótesis y se muestra la discrepancia.
- Las fronteras actuales en disputa se representan como tales, con sus fuentes.
- El texto generado por IA no es una fuente. Puede ayudar a redactar, pero cada dato necesita su cita.

## Accesibilidad

El objetivo es WCAG 2.2 nivel AA. Un mapa no es accesible por sí solo, así que:

- La línea temporal se maneja con teclado y anuncia el año.
- Existe una lista de las entidades visibles en el año elegido, equivalente al mapa.
- El color nunca es la única pista, y se respeta la preferencia de reducir el movimiento.

## En producción

- Registros estructurados, seguimiento de errores y aviso si el servicio no responde.
- Copia diaria de la base de datos fuera del servidor, y restauración probada cada trimestre.
- Cada incidente grave deja una nota breve con la causa y la medida para que no se repita.

## Revisión del proceso

Al cerrar cada fase se miran cuatro cifras: tiempo desde el primer commit hasta producción, frecuencia de despliegue, cambios que hubo que revertir y errores de datos comunicados por usuarios. Un control que no aporta se elimina.
