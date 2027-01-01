# Modelo de datos

Este documento describe lo que está programado. El modelo acordado, al que hay que llegar, está en el [modelo conceptual](domain-model.md).

Todo lo que tiene página propia es una **entidad**: un estado, una ciudad, una persona, una familia o una religión. Lo que cambia con el tiempo se guarda aparte con su intervalo de fechas. Añadir un tipo nuevo no obliga a rehacer lo anterior.

## Las tablas

Todas las tablas, con sus columnas y sus relaciones, están en [data-model.html](data-model.html). Es una página que se abre en el navegador sin servidor, con buscador, diagramas y una ficha por tabla. GitHub solo enseña su código, así que hay que descargarla o abrirla desde el repositorio clonado.

La página se genera de la propia base de datos y de las descripciones de `packages/db/docs/model.json`. Después de una migración, `pnpm docs:model` la vuelve a escribir. Las pruebas fallan si no está al día o si a una columna le falta su descripción.

Aquí se explican las reglas que no se ven en las tablas.

## Tiempo

- Los intervalos incluyen el inicio y excluyen el final. Un estado que termina el 1 de enero de 27 a. C. y otro que empieza ese día no se solapan.
- Se guardan como `daterange` en calendario gregoriano extendido hacia atrás. PostgreSQL admite fechas desde 4713 a. C., suficiente para el alcance.
- La **precisión** (día, mes, año, década, siglo) se guarda junto a la fecha. Un «hacia 1200 a. C.» no se muestra como si fuera un día exacto.
- La fecha tal como la da la fuente se conserva en formato EDTF, incluidas las dudas y el calendario original.
- **En las teselas** se usa el año astronómico como número entero: 1 a. C. es 0 y 4000 a. C. es -3999. La fórmula para un año *n* a. C. es `1 - n`. La interfaz siempre muestra «a. C.».
- Las conversiones viven solo en `packages/domain`. PostgreSQL devuelve -4000 al extraer el año de 4000 a. C., mientras que JavaScript usa -3999, así que convertir en varios sitios produciría errores de un año.

## Territorios

Una entidad no puede mostrar dos territorios publicados a la vez dentro de la misma hipótesis. Lo garantiza la base de datos:

```sql
CREATE EXTENSION btree_gist;

ALTER TABLE territory_version
  ADD CONSTRAINT territory_no_overlap
  EXCLUDE USING gist (
    entity_id  WITH =,
    hypothesis WITH =,
    shown      WITH &&
  ) WHERE (status = 'published') DEFERRABLE;
```

Un imperio compuesto por varios territorios se guarda con `composed`. Su superficie es la suma de la de sus miembros, unidos a él con la relación `part_of`, y el mapa solo dibuja su contorno.

Se ha probado en PostgreSQL 16 con fechas desde 4000 a. C.: acepta intervalos contiguos, borradores e hipótesis alternativas, y rechaza el solape publicado. La prueba no incluyó la columna de geometría.

Dos entidades distintas sí pueden ocupar el mismo suelo, porque hubo vasallajes y condominios. No se trata como error.

## Regiones

Una región es una entidad de clase `region`, con sus nombres y sus versiones de fronteras, como un estado. Sus vínculos son relaciones con años:

| Tipo | Va a | Se lee |
| --- | --- | --- |
| `region_held_by` | un estado | Controlada de hecho por |
| `part_of` | un estado | Parte de |
| `vassal_of`, `nominal_vassal_of` | un estado | Vasallo de, Vasallo nominal de |
| `region_inside` | otra región | Dentro de la región |
| `gives_rise_to` | un estado | Da lugar a |

Los tipos que tienen `regions` en `relation_type` salen de un estado o de una región. Por eso un estado puede pasar a ser región, o al revés, sin tocar sus vínculos. Un imperio formado por otros no puede, porque el mapa lo dibuja como la suma de sus partes.

- El mapa pinta la región del color del primer estado que encuentre, en el orden de la tabla. Sin estado propio sigue a la región de la que depende, y sin ninguno tiene su color.
- `map_territory` da ese estado en `painted_as`, y parte los años de unas fronteras cada vez que cambia. Lo mismo hace con un estado cuando entra en un imperio o sale de él. Las fronteras guardadas siguen siendo una sola versión.
- Una ciudad que no está dentro de ningún estado pertenece al que tiene la región que la rodea. Hace falta en los imperios compuestos, que no cuentan como terreno propio.

### Pasar una región a otro estado

La mutación `transferRegion` prepara de una vez todo lo que cambia, como borradores de un mismo `change_batch` de formato `transfer`:

- Termina los vínculos que la región tenía con otros estados y abre el nuevo. `region_held_by` solo termina otro control de hecho, porque la región puede seguir siendo parte de otro estado.
- Quita su terreno a los estados que la pierden y se lo da a los que la ganan, también a los imperios de los que son parte. Sale un cambio por cada versión de las fronteras en esos años. El contorno de un imperio compuesto sigue siéndolo: lo dice `composed` en `change_territory`.
- Si un estado se quedara sin terreno, no propone nada para él.

El editor corrige o borra cada borrador, y los envía juntos a revisión. `mismatches`, en un cambio de fronteras, avisa cuando más del 5 % de una región queda fuera de su estado o dentro de otro. Se compara con el mapa, y dentro de un traspaso, con los vínculos que van en él.

## Etapas

Una etapa es un nombre con sus años en la historia de un estado, como la República en Roma. No tiene fronteras, puede ir dentro de otra y no comparte años con las de su nivel.

`stage_version` es una versión de todas las etapas de un estado, y `stage`, cada una de ellas. Se editan juntas, en un solo cambio, para que siempre encajen: mover el límite entre dos toca las dos a la vez. Cada etapa guarda su fuente, y conserva la que tenía si el cambio no la toca.

## Unir estados

Algunos estados llegan de las fuentes repartidos en varios, uno por etapa, o repetidos. Al unirlos, uno se queda y los demás salen del mapa: su `entity` pasa a `merged`, y `merged_into` dice quién lo tiene ahora. Su dirección lleva al que se queda.

El que se queda recibe una copia de las fronteras, con sus fuentes, y de los nombres en los años en que no tenía fronteras. En los años que comparten mandan las suyas. También recibe las relaciones, salvo de qué era parte o vasallo en los años que comparten.

El otro conserva todo lo suyo, así que deshacer es quitar las copias y volver a mostrarlo. Mientras siga publicada, la unión impide publicar otros cambios sobre el que salió y deshacer aquellos de los que depende.

La mutación `mergeStates` prepara de una vez, como borradores de un `change_batch` de formato `merge`, una unión por cada estado que sale y las etapas del que se queda: una por cada estado, con su nombre, y dentro las que ya tuviera. Dos regiones también se pueden unir, una a una, con `saveMergeChange`.

Dos seguidos con el mismo nombre comparten etapa, y si solo saldría una, no se añade ninguna.

## Nombre general

El mapa escribe en cada año el nombre de ese año: «Segundo Imperio francés» en 1860. Donde no hay año, como en la ficha, el buscador o los vínculos, se usa el nombre general, «Francia». Está en `entity.general_name_es` y `general_name_en`, y si falta se usa el último nombre. Se cambia con `saveNameChange` y `isGeneral`, solo en estados y regiones.

El índice de cada época lleva una entrada por cada nombre que tuvo un estado en ella. El navegador busca en cada año el nombre del estado al que pertenece un territorio.

## Disputas

Una zona en disputa no es de nadie en el modelo: `dispute_version` guarda su forma y sus años, y `dispute_party`, quién la controla (`controls`) y quién la reclama (`claims`), cada uno con sus años. Una parte puede no ser un estado del mapa, como Palestina, y entonces solo tiene nombre.

El mapa raya la zona sobre el color que dé la fuente de las fronteras y no elige una versión. Las disputas se publican en un único fichero para todos los años, como las ciudades. La API las da en `disputes` y `dispute`.

## Topónimos y etnónimos

Un topónimo nombra un lugar, y un etnónimo, un pueblo. No son entidades: `place_name_version` guarda su clase, su nombre, sus años y un punto aproximado. También guarda el estado que usaba el nombre (`used_by_id`) y, si se sabe, la ciudad o la región a que se refiere (`refers_to_id`). Si ese estado se une a otro, la vista `place_name` da el que lo recibió.

No se importa ninguno: se añaden desde el panel. Cada clase se publica en un único fichero para todos los años, que el mapa solo pide al encender su capa. La API los da en `placeNames` y `placeName`.

## Rutas

Una ruta es de una de seis clases, que le dan su color en el mapa:

| `kind` | Clase |
| --- | --- |
| `trade` | Comercial y económica |
| `military` | Militar y estratégica. La marcha de un ejército no es una ruta, sino una [campaña](#campañas) |
| `exploration` | Exploración y descubrimiento |
| `migration` | Migratoria y demográfica |
| `cultural` | Cultural, religiosa y de peregrinación |
| `road` | Transporte y comunicación, también si es un ferrocarril o un canal |

Los ríos se guardan en las mismas tablas, con `river`, pero no son rutas: no tienen clase, y en el mapa van en su propia capa.

Una ruta tampoco es una entidad: `route_version` guarda su clase, su nombre, sus años y, si se saben, su subtipo, las otras clases a las que pertenece (`other_kinds`) y su descripción. Los subtipos están en `route_subtype`, y los administradores añaden los que faltan desde el panel. Las seis clases son fijas, porque el mapa depende de ellas.

Sus tramos están en `route_leg`, cada uno con una línea, sus años, su fuente si no es la de la ruta, y cuatro datos que deciden cómo se dibuja. Cada rasgo del dibujo significa una sola cosa:

- `medium`, por dónde va: continuo por tierra o en ferrocarril, y discontinuo por mar o por río.
- `certainty`, cuánto se sabe de su trazado: nítido si es conocido, y difuso si es aproximado o supuesto, como las fronteras.
- `direction`, hacia dónde va: con una punta en el extremo al que llega, en los dos o en ninguno. Es relativa al orden en que se dibujó la línea.
- `importance`, lo que importa según quien la edita, de 1 a 3: su grosor. No es una cantidad.

Una ruta ocurre de una de dos maneras, y eso no depende de su clase:

- **En uso durante unos años**, como una calzada. Cada tramo tiene sus años.
- **Un recorrido que avanza** (`journey`), como un viaje o una migración. Cada tramo tiene una salida y una llegada (`departed` y `arrived`), en EDTF y en el calendario de la ruta, y sus años salen de ellas. Se puede reproducir en el mapa como una campaña. Un río no puede serlo.

Los tramos se agrupan en etapas (`stage`), que van una detrás de otra, o en ramales (`branch`), que pueden ir a la vez. Al reproducir un recorrido, los tramos de un mismo ramal van seguidos, y un ramal no espera a otro. Al abrir una ruta en el mapa, el color deja de ser el de su clase y distingue sus ramales o, si no tiene, sus etapas. El resto del mapa se atenúa.

Sus participantes están en `route_state`, también con años. Cada uno es un estado del mapa o solo un nombre, como el de una persona o un pueblo, y puede decir qué hizo: la controló, la construyó, la promovió, la recorrió o la sufrió. Solo un río puede no tener participantes. Si un estado se une a otro, el mapa y la API dan el que lo recibió.

Sus paradas están en `route_stop`, en orden: el origen, las escalas y el destino, con su fecha si se sabe. Cada una es una ciudad o un yacimiento del mapa, o un nombre con su punto.

Lo que se llevaba por ella está en `route_good`, en orden: cada mercancía dice si iba a la ida, a la vuelta o en los dos sentidos, y puede ir por un solo tramo. Las cifras están en `route_figure`, con su cantidad, su unidad, sus años y su fuente si no es la de la ruta. No cambian el dibujo, porque no se pueden comparar toneladas con personas. `resource` repite la primera mercancía, para los programas anteriores a ellas.

Una ruta puede ser parte de otra mayor (`parent_id`), como cada viaje de Colón. La mayor puede no tener tramos propios: entonces está en el mapa en los años en que lo está alguna de las suyas. Al abrirla, cada una tiene su color, y se reproducen juntas las que avanzan. Una ruta no puede ser parte de sí misma, y un río no es parte de ninguna.

Dos datos dependen de la clase, aunque sea secundaria: una migración puede tener una o varias causas (`causes`), que son climática, económica, bélica o forzosa, y una ruta militar puede ser de una guerra (`war_id`).

No vienen de las fuentes importadas: se añaden desde el panel, donde cada línea que se dibuja o se pega es un tramo, o con un fichero. Se publican en un único fichero para todos los años, que el mapa solo pide al encender la capa de una clase o la de los ríos. Una ruta sale con la capa de cualquiera de sus clases. Un año sin tramos no muestra la ruta. La API las da en `routes` y `route`.

## Sucesos

Un suceso es una batalla, un asedio, un tratado u otra cosa que pasó en un punto. Tampoco es una entidad: `event_version` guarda su clase, su nombre, su fecha, un punto aproximado, la ciudad donde fue (`place_id`), si está en el mapa, y el resultado. Quién participó está en `event_party`, cada uno con su papel, quién lo mandaba y si venció. Un participante puede no ser un estado ni una región del mapa, y entonces solo tiene nombre.

La fecha es tan exacta como la fuente: un año, un mes o un día, o dos fechas si duró un tiempo.

- `dated` la guarda como la da la fuente, en [EDTF](https://www.loc.gov/standards/datetime/): `-0215-08-02` es el 2 de agosto de 216 a. C., `1200~` es hacia 1200 y `1453-04-06/1453-05-29` es un asedio.
- `calendar` dice si la fuente usa el calendario juliano o el gregoriano. La ficha avisa cuando un día es del juliano.
- `valid` son los días en que pudo ocurrir, en el calendario gregoriano. Sirve para ordenarlos y compararlos. Los años que se ven son los de `dated`, para que un día de finales de diciembre no cambie de año al convertirlo.

No se importa ninguno: se añaden desde el panel. Se publican en un único fichero para todos los años, que el mapa solo pide al encender su capa. Casi todos duran un año o menos, así que el mapa tiene además una lista con los de todos los años. La API los da en `events` y `event`.

Una batalla dice en `forms` cómo se luchó: por tierra, por mar, por aire o con bombardeo, o de varias formas a la vez. También puede ser parte de un asedio, `siege_id`, y entonces el mapa la enseña en su ficha.

## Guerras

Una guerra dura un tiempo y puede ser parte de otra mayor, `parent_id`. Como un suceso, no es una entidad: `war_version` guarda su clase, su nombre, sus fechas y cómo acabó. Tiene al menos dos bandos, en `war_side`, y cada uno, al menos un miembro, en `war_member`. Un miembro puede entrar tarde (`joined`), salir antes (`withdrew`) o estar en los dos bandos en años distintos.

- Una batalla, un asedio o un tratado dice en `war_id` de qué guerra fue parte. Una batalla sin guerra toma la de su asedio.
- Si una guerra o un asedio sale del mapa, lo que contenía se queda, sin él. Si vuelve, lo recupera. Por eso `war_id`, `siege_id` y `parent_id` no tienen clave ajena.
- La API no deja que una guerra acabe dentro de sí misma, pero deshacer cambios puede cerrar un círculo. Quien recorra las guerras tiene que recordar por cuáles ha pasado.
- El panel avisa cuando algo queda fuera de los años de su guerra, y deja guardarlo.

Se publican en un único fichero, que el mapa pide con los sucesos. Al abrir una guerra, el mapa da un color a cada bando y atenúa el resto. Las fronteras no cambian. La API las da en `wars` y `war`.

## Campañas

Una campaña sigue a un ejército de un solo bando. Como una guerra, no es una entidad: `campaign_version` guarda su nombre, sus fechas, quién la dirigió y cómo acabó.

- Dice su guerra en `war_id` y su bando en `side_id`. Cada bando conserva su `side_id` cuando alguien cambia la guerra, así que se puede renombrar u ordenar de otra forma sin que la campaña lo pierda. Sin guerra, `side_name` dice de quién era el ejército.
- Se compone de movimientos, en `campaign_movement`: una línea en el sentido de la marcha, cuándo salió, cuándo llegó y su fuente, que es la de la campaña si nadie ha dado otra. Van uno detrás de otro, dentro de las fechas de la campaña, y la API rechaza los que no.
- Sus batallas y asedios están en `campaign_event`. Uno puede estar en varias campañas, como las de los dos bandos.
- Si su guerra o una de sus batallas sale del mapa, la campaña se queda, sin ella.

Se publican en un fichero que el mapa pide con los sucesos y las guerras. Trae los días en que se dibuja cada movimiento, que calcula `scheduleMovements`, en `packages/domain`. Cuando la fuente solo da el mes o el año, los movimientos se reparten esos días, y el mapa muestra la fecha con la exactitud de las fuentes, no con la del cálculo.

Al reproducir una guerra o una campaña, las flechas avanzan con el color de su bando y los sucesos aparecen en su fecha. La API las da en `campaigns` y `campaign`.

## Ciudades

Una ciudad es una entidad con un punto en vez de territorio. Su estado cambia con el tiempo, así que es una relación con fechas, `located_in`, igual que `capital_of`. La importación deduce `located_in` de las fronteras de cada año y lo marca con `derived`. Cómo se corrige está en [las fuentes](../data/sources.md#ciudades).

Las ciudades de un imperio compuesto son las de sus miembros en ese año. La API las da en `cities`, aparte de las demás relaciones, porque un estado puede tener cientos.

## Yacimientos

Un yacimiento es un lugar con restos que no es una ciudad, como una necrópolis o una mina. Es una entidad de clase `site`, con su propia capa del mapa. Guarda lo mismo que una ciudad, un punto y unos años, así que los dos comparten `city_version` y el cálculo de `located_in`. La vista `city` da los dos, y `entity.kind` los distingue. La API los da en `sites`, junto a `cities`.

Los tipos que tienen `sites` en `relation_type` salen de una ciudad o de un yacimiento. Hoy es solo `located_in`: un yacimiento no puede ser capital.

## Culturas arqueológicas

Una cultura arqueológica, como El Argar, es un estado con `is_culture`. El mapa la dibuja igual, y su ficha lo dice. Una región no puede serlo. Se elige al añadir el estado o después, con un `change_kind`, y se deshace igual que el paso de estado a región.

## Descripciones

Un estado, una región, una ciudad o un yacimiento puede tener una descripción en español, que se lee en su ficha. No tiene años: cuenta la última, que está en `entity`, y `description_version` guarda todas. Su fuente es la del cambio que la escribió. Cada etapa puede tener también la suya, en `stage`.

## Recursos

Un recurso es un vídeo, un artículo, una monografía o una reconstrucción 3D sobre lo que hay en el mapa. No es una entidad: `resource_version` guarda su tipo, su título, su dirección web, sus autores, su año, su idioma y lo propio de su tipo, y `resource_entity`, las fichas en las que sale, que pueden ser varias. No tiene que ver con el `resource` de una ruta, que es su primera mercancía.

- Una monografía, o un artículo con DOI, puede no tener dirección web. Los demás la necesitan. De una reconstrucción solo se guarda el enlace, no el modelo.
- `about` son los años de los que trata. Sin ellos, trata de todos los de sus fichas.
- No cita una fuente, porque lo es él mismo.
- Si un estado se une a otro, sus recursos pasan a la ficha del que lo recibió.

La API los da en `resources`, dentro de cada entidad, ordenados por tipo y por `position`. No están en los ficheros del mapa, así que publicar uno no los vuelve a generar.

## Relaciones

Los tipos viven en una tabla, `relation_type`, con su nombre desde cada lado: «Vasallo de» y «Sus vasallos». Los administradores añaden otros desde el panel, y las fichas del mapa los muestran sin cambiar el código. Un tipo solo se puede borrar si nadie lo ha usado, y los del proyecto no se borran, porque el mapa se apoya en ellos. Los primeros son `part_of`, `belongs_to_group`, `vassal_of`, `nominal_vassal_of`, `allied_with`, `personal_union_with`, `located_in` y `capital_of`. Después llegarán otros como `sucede_a`, `hijo_de`, `casado_con`, `pertenece_a_casa` y `combate_en`. Cada tipo declara qué clases de entidad admite, y la API rechaza las combinaciones sin sentido.

### Genealogías en Neo4j

Los parentescos se guardan en PostgreSQL como cualquier otra relación, con sus citas y su historial. Desde la fase 5, el worker los escribe también en Neo4j al publicarlos, donde se recorren. El [ADR 0015](../adr/0015-graph-in-step.md) amplía esa copia a todas las entidades y relaciones publicadas.

| En PostgreSQL | En Neo4j |
| --- | --- |
| Entidad de tipo persona | Nodo `Person` |
| Entidad de tipo familia | Nodo `House` |
| `hijo_de`, `casado_con`, `pertenece_a_casa` | `CHILD_OF`, `MARRIED_TO`, `MEMBER_OF`, con sus fechas |

- Cada nodo lleva el identificador de su entidad en PostgreSQL. La API toma de Neo4j la forma del árbol y de PostgreSQL el contenido de cada ficha.
- Nadie escribe en Neo4j salvo el worker.
- Un trabajo periódico compara ambas bases y avisa si difieren. Ante la duda, el grafo se regenera entero.

## Personas del panel

`member` guarda quién puede usar el panel, con su rol. `member_session`, `member_credential` y `member_link` son de Better Auth: las sesiones abiertas, las contraseñas con hash y los enlaces para elegirlas, también con hash.

## Cambios

Lo que se edita en el panel no toca las tablas del mapa: se guarda en `change`, con su autor, su fuente y su situación. Cada cambio tiene además una fila en una de estas tablas, con sus años:

- `change_territory`: las fronteras de un estado o de una región. Si es nueva y es una región, `new_region` lo dice, y si es una cultura arqueológica, `new_culture`.
- `change_city`: el punto de una ciudad o de un yacimiento y qué se sabe de su primer año. Si es un yacimiento nuevo, `new_site` lo dice.
- `change_relation`: que una entidad tuvo una relación con otra o, con `holds` a falso, que no la tuvo.
- `change_name`: cómo se llamó un estado o una ciudad, en español, en inglés o en los dos.
- `change_stages`: todas las etapas que tendrá un estado, que están en `change_stage`.
- `change_dispute`: todo lo que el mapa tendrá de una zona en disputa, con sus partes en `change_dispute_party`. Con `holds` a falso, la quita.
- `change_place_name`: todo lo que el mapa tendrá de un topónimo o un etnónimo. Con `holds` a falso, lo quita.
- `change_route`: todo lo que el mapa tendrá de una ruta, con sus tramos en `change_route_leg`, sus participantes en `change_route_state`, sus paradas en `change_route_stop`, sus mercancías en `change_route_good` y sus cifras en `change_route_figure`. Con `holds` a falso, la quita.
- `change_war`: todo lo que el mapa tendrá de una guerra, con sus bandos en `change_war_side` y sus miembros en `change_war_member`. Con `holds` a falso, la quita.
- `change_campaign`: todo lo que el mapa tendrá de una campaña, con sus movimientos en `change_campaign_movement` y sus sucesos en `change_campaign_event`. Con `holds` a falso, la quita.
- `change_dated_event`: todo lo que el mapa tendrá de un suceso, con sus participantes en `change_dated_event_party`. Con `holds` a falso, lo quita. No se llama `change_event` porque así se llama el historial.
- `change_resource`: todo lo que las fichas tendrán de un recurso, con ellas en `change_resource_entity`. Con `holds` a falso, lo quita. No cita una fuente.
- `change_description`: la descripción de una entidad, o ninguna para quitar la que tiene.
- `change_kind`: si una entidad es un estado, una cultura arqueológica o una región. Tampoco cita una fuente.
- `change_merge`: el estado o la región que recibe lo de otro, que sale del mapa.
- `change_colour`: el color de un estado y su tono dentro de un imperio. No cita ninguna fuente, porque es una decisión de quien edita el mapa.

El estado, la ciudad o el yacimiento es uno del mapa o uno nuevo, con sus nombres y, si se quiere, su descripción. Una relación solo une entidades que ya están en el mapa. El porqué está en el [ADR 0014](../adr/0014-own-data-model.md).

`api_key` guarda las claves de la API: quién las creó, qué permiten, cuándo caducan y su hash. Un cambio que llega con una clave apunta a ella, y su autor es quien la creó.

`change_batch` guarda los ficheros recibidos: su situación, los errores de cada fila y, hasta que se leen, su contenido. Cada cambio de un fichero apunta a él y a su fila. Si un fichero trae un estado nuevo con varias fronteras o etapas, el primer cambio lo añade y los demás se refieren a él con el id de ese cambio, que será el del estado. Por eso se publican después y se deshacen antes. Lo mismo hacen las rutas del fichero con sus estados, en `change_route_state`. También agrupa los cambios de un [traspaso](#pasar-una-región-a-otro-estado) y de una [unión](#unir-estados).

`change_event` guarda el historial: cada paso, con quién lo dio, cuándo y su comentario.

### Aplicar y deshacer

Publicar un cambio no borra nada: añade una versión encima de las que había. Cada versión de unas fronteras, de una relación o de un nombre tiene:

- `valid`: los años que dice. No cambian nunca.
- `layer`: el orden en que se aplicó. Lo importado está en la capa 0, debajo de todo.
- `shown`: los años que se ven en el mapa, es decir, los de `valid` que no tapa ninguna versión posterior.

El worker aplica los cambios en el orden en que se publicaron:

- Las filas que crea un cambio llevan su `change_id`. Un estado o una ciudad nuevos toman el identificador del cambio que los añade.
- Deshacer uno es quitar sus versiones y calcular otra vez `shown`. Vuelve lo que había debajo, y lo que dicen los cambios posteriores se queda como está. El panel avisa si los hay.
- De una ciudad, de una zona en disputa, de un topónimo, de un etnónimo, de una ruta, de un recurso, de un suceso o de las etapas de un estado solo cuenta la última versión entera, la que tiene `current`.
- Un nombre que llega a un extremo de la vida de lo que nombra no tiene límite por ese lado. Así sigue siendo el último, y vale también para los años que se añadan después. El `slug` no cambia con el nombre, para que las direcciones sigan funcionando.
- Un color no tiene años: cuenta el último, que está en `entity`. `colour_version` guarda los anteriores, incluido el de la importación. Lo mismo hacen `kind_version` con la clase, estado o región, y `general_name_version` con el nombre general.
- Que una relación no existió también es una versión, con `holds` a falso. Tapa a las anteriores y no se ve.
- Un `located_in` tapa cualquier otro de esa ciudad en esos años, porque solo puede estar en un estado. Lo que dice una persona tapa siempre lo deducido de las fronteras.
- El estado deducido de una ciudad no tiene versiones: se calcula otra vez cuando cambian las fronteras de su alrededor. Si un cambio mete la ciudad en un estado donde no estaba, sale de los demás.
- Las fronteras se recortan con el mar, que está en `sea`, y sus años con el final del mapa. En una zona en disputa solo se recorta el terreno que no estaba antes, porque ese mar no tiene las islas más pequeñas.
- Si un cambio no se puede aplicar, `problem` dice por qué y los demás siguen adelante. Si le faltaba una entidad, se intenta de nuevo cuando otro cambio la añade.

Lo que lee el mapa y la API sale de ocho vistas: `map_territory`, `map_relation`, `city`, `entity_name`, `dispute`, `place_name`, `route` y `event`.

Unas fronteras nuevas solo cambian su estado. El vecino conserva las suyas, así que ceder terreno de uno a otro son dos cambios.

`map_update` guarda los años que ya han cambiado en las tablas y todavía no en los ficheros del mapa. Si la generación falla, se repite. También guarda cuándo se importaron las fuentes, `imported_at`: hasta entonces no se aplica ningún cambio, y después no se importa más.

## Procedencia

- Ningún territorio ni relación se publica sin al menos una cita.
- Cada edición crea una versión con su autor. Nada se sobrescribe sin rastro.
- Lo importado queda siempre debajo de las correcciones, con su fuente.
