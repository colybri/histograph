# Arquitectura

Histograph separa lo que se lee mucho de lo que se escribe poco. El mapa público se sirve con ficheros estáticos desde una CDN. La API y la base de datos solo trabajan para las fichas, la búsqueda y la edición. El frontal y el backend son aplicaciones separadas que se comunican por la API.

## Componentes

```mermaid
flowchart LR
  visitante([Visitante])
  editor([Editor])
  externo([Sistema externo])

  subgraph cdn[CDN y almacenamiento de objetos]
    web[Web<br/>Astro + React + MapLibre]
    admin[Administración<br/>React + Terra Draw]
    teselas[(Teselas PMTiles<br/>territorios, base y relieve)]
    medios[(Medios<br/>imágenes, planos y 3D)]
  end

  subgraph servidor[Backend]
    api[API GraphQL<br/>Fastify + Mercurius]
    worker[Worker<br/>importar y generar teselas]
    db[(PostgreSQL + PostGIS<br/>fuente de verdad)]
    grafo[(Neo4j<br/>genealogías, fase 5)]
  end

  visitante --> web
  editor --> admin
  externo -->|clave de API| api
  web --> teselas
  web --> medios
  web -->|fichas y búsqueda| api
  admin --> api
  api --> db
  worker --> db
  worker -.->|sincroniza| grafo
  api -.->|árboles y afinidad| grafo
  worker -->|publica| teselas
```

| Componente | Responsabilidad | Tecnología | Decisión |
| --- | --- | --- | --- |
| Web | Mapa, línea temporal, fichas y wiki | Astro 7, React 19, MapLibre GL JS 6 | [0003](../adr/0003-map-engine.md), [0008](../adr/0008-frontend.md) |
| Administración | Alta, edición y revisión | React 19, Vite, Terra Draw | [0008](../adr/0008-frontend.md) |
| API | Lectura pública, escritura y permisos | Node.js 26, Fastify 5, Mercurius, Pothos | [0007](../adr/0007-api.md) |
| Worker | Importaciones y generación de teselas | Node.js 26, pg-boss, tippecanoe | [0004](../adr/0004-tiles-by-epoch.md) |
| Base de datos | Fuente de verdad de todos los datos | PostgreSQL 18, PostGIS 3.7 | [0006](../adr/0006-databases-and-time.md) |
| Grafo | Copia de entidades y relaciones para recorrer el grafo, desde la fase 5 | Neo4j Community | [0015](../adr/0015-graph-in-step.md) |
| Teselas | Territorios, mapa base, relieve y terreno de las batallas | PMTiles en almacenamiento S3 | [0004](../adr/0004-tiles-by-epoch.md), [0005](../adr/0005-relief-and-zoom.md) |

En producción, el backend se ejecuta en un servidor de OVHcloud, y Cloudflare sirve la web, las teselas y los medios. El motivo está en el [ADR 0010](../adr/0010-cloud-platform.md) y el reparto, en el [diagrama de despliegue](deployment.md). En local, todo se levanta con el [entorno en Docker](../development/local-environment.md).

## Organización del código

```text
apps/
  web/        Sitio público
  admin/      Panel de administración
  api/        API GraphQL
  worker/     Trabajos en segundo plano
packages/
  domain/     Reglas históricas y de tiempo, sin dependencias de infraestructura
  contracts/  Esquema GraphQL publicado y tipos generados para los clientes
  map/        Mapa y línea temporal reutilizables
  db/         Migraciones y consultas
data/         Correcciones y metadatos de importación
docs/         Esta documentación
```

`domain` no importa nada de las aplicaciones ni de la base de datos. Una regla automática lo comprueba en cada cambio.

## Flujos principales

### Mover la línea temporal

```mermaid
sequenceDiagram
  participant N as Navegador
  participant C as CDN
  N->>C: manifiesto de épocas
  C-->>N: épocas y dirección de cada fichero
  N->>C: teselas visibles de la época actual
  C-->>N: polígonos, e índice con sus años
  Note over N: Cambiar de año dentro de la época<br/>solo se encienden y apagan polígonos, sin red
  N->>C: precarga de la época vecina
```

### Publicar un cambio

```mermaid
sequenceDiagram
  participant E as Editor
  participant A as API
  participant D as PostgreSQL
  participant W as Worker
  participant C as CDN
  E->>A: envía un borrador a revisión
  Note over E,A: Un administrador lo publica
  A->>D: anota la situación y quién la cambió
  A-->>E: publicado, mapa en actualización
  W->>D: ve que hay cambios sin aplicar y los aplica
  W->>D: lee las épocas afectadas
  W->>C: sube ficheros nuevos y después el manifiesto
  Note over C: Un fichero publicado nunca se modifica.<br/>Volver atrás es restaurar el manifiesto
```

El worker mira cada tres segundos si hay algo que aplicar o que deshacer. Lo que se publica mientras trabaja va junto en la vuelta siguiente. Con los datos reales y en una máquina de cuatro núcleos se ha medido:

| Cambio publicado | Hasta estar en el mapa |
| --- | --- |
| Una ciudad | 2 s |
| Las fronteras de un imperio durante 150 años, una época | 21 s |
| Las mismas durante 2.000 años, 28 épocas | 111 s |

La ficha cambia a la vez que las tablas, aunque la CDN puede guardar la anterior hasta cinco minutos.

#### El terreno de una batalla

Cada batalla y cada asedio tiene su página, en `/batalla?event=…`, con el relieve en 3D de sus alrededores. El [ADR 0005](../adr/0005-relief-and-zoom.md) lo deja fuera del mapa general, que se queda en el zoom 8.

- Después de cada publicación, el worker busca los lugares nuevos y extrae de Mapterhorn las teselas de zoom 9 a 12 que los rodean, con pasos de altura de un metro. Va aparte de los cambios, que no esperan a esa descarga. Tarda unos segundos y ocupa entre 2 y 7 MB por lugar.
- `terrain.json` dice qué fichero tiene cada lugar. Si el terreno varía menos de 30 metros o es mar abierto, lo anota y la página no dibuja el relieve.
- Si Mapterhorn no responde, el worker lo intenta de nuevo a los diez minutos. Mientras tanto, la página muestra lo demás y avisa de que falta el relieve.

#### Situación de un cambio

```mermaid
stateDiagram-v2
  state "Borrador" as draft
  state "En revisión" as review
  state "Publicado" as published
  state "Rechazado" as rejected
  state "Deshecho" as undone
  [*] --> draft
  draft --> review: enviar
  review --> published: publicar
  review --> rejected: rechazar, con el motivo
  review --> draft: devolver
  rejected --> draft: devolver
  published --> undone: quitar del mapa
  undone --> draft: devolver
```

Publicar, rechazar y quitar del mapa son pasos de los administradores. Los demás los da también el autor. Cada paso queda en el historial del cambio. No se puede quitar un cambio que añadió un estado o una ciudad mientras haya otros publicados que dependan de él.

## API

- GraphQL en `/graphql`, con el esquema publicado en el repositorio.
- Geometrías en GeoJSON y paginación por cursor.
- La web y el panel usan consultas fijadas de antemano, que la CDN puede guardar. Se piden por `GET` en `/graphql/queries/<hash>`.
- El mapa funciona sin la API: las teselas ya traen el nombre, las fechas y la superficie. De la API salen la búsqueda y el resto de la ficha.
- Terceros: lectura sin clave, con límite de profundidad, coste y frecuencia por consulta.
- Escritura con [clave](../api/README.md), que caduca y se puede anular. Lo que envía entra en revisión, salvo que la clave pueda publicar. De la clave solo se guarda su hash.
- Las altas admiten un identificador propio, `idempotencyKey`, para que reintentar no duplique datos.
- Las [cargas de GeoJSON o CSV](../api/README.md#enviar-un-fichero) van por HTTP normal, como lotes asíncronos con informe de errores por fila. La API los lee de uno en uno, y se guarda todo el fichero o nada. Si se para a medias, empieza de nuevo al arrancar.

### Roles

| Rol | Puede |
| --- | --- |
| Lector | Ver el panel |
| Editor | Lo anterior, preparar cambios, que solo él y los administradores pueden corregir, y enviarlos a revisión |
| Administrador | Lo anterior, publicar los cambios, quitarlos del mapa y gestionar a las personas, los tipos de relación y las claves de la API |

Un cambio de rol se aplica al momento. A quien se le cierra el acceso pierde sus sesiones, pero su nombre se conserva, porque el historial lo cita. Siempre queda al menos un administrador.

## Presupuestos de rendimiento

Son objetivos que la fase 0 debe confirmar en un móvil de gama media con conexión 4G.

| Medida | Objetivo |
| --- | --- |
| Primer mapa visible | 3 s |
| Cambio de año dentro de una época | 100 ms |
| Cambio de época ya precargada | 300 ms |
| Tesela de territorios más pesada, comprimida | 200 KB |
| JavaScript inicial de la página del mapa, comprimido | 500 KB |
| Respuesta de la API, percentil 95 | 300 ms |
| Publicar un territorio hasta verlo en el mapa | 5 min |

## Seguridad

- Sesiones en cookie para el panel y claves con hash para la API. Nunca se guarda una clave en claro.
- La API solo atiende una sesión si la petición sale de una página del panel. Las consultas guardadas en la CDN nunca llevan sesión.
- Nadie puede registrarse. Un administrador añade a cada persona y le envía un enlace de un solo uso, que caduca a los tres días, para que elija su contraseña.
- Diez intentos de entrar por minuto desde cada dirección.
- Permisos comprobados en la API, no solo en la interfaz.
- Toda escritura queda en el historial con autor, fecha y valor anterior.
- Límites de profundidad y coste en GraphQL, para que una consulta no agote el servidor.
- Validación de tamaño y geometría en cada carga, para que un polígono malicioso no bloquee el servidor.
- El texto de la wiki se guarda como contenido estructurado y se limpia al mostrarlo.
- Los secretos viven en la plataforma y no en el repositorio, que es público.

## Límites conocidos

- Si el backend cae, el mapa sigue funcionando desde la CDN, pero no la búsqueda ni la edición. De las fichas, solo se ven las que la CDN tenga guardadas.
- Desde la fase 5, si Neo4j está parado no se puede publicar, aunque sí guardar borradores y revisar. El motivo está en el [ADR 0015](../adr/0015-graph-in-step.md).
- Las costas son las actuales en todas las épocas. Es incorrecto en zonas como la antigua Mesopotamia, y se avisa al usuario.
