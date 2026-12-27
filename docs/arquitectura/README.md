# Arquitectura

Histograph separa lo que se lee mucho de lo que se escribe poco. El mapa público se sirve con ficheros estáticos desde una CDN. La API y la base de datos solo trabajan para las fichas, la búsqueda y la edición. Así un único servidor pequeño basta para empezar.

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

  subgraph servidor[Servidor]
    api[API<br/>Fastify]
    worker[Worker<br/>importar y generar teselas]
    db[(PostgreSQL + PostGIS)]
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
  worker -->|publica| teselas
```

| Componente | Responsabilidad | Tecnología | Decisión |
| --- | --- | --- | --- |
| Web | Mapa, línea temporal, fichas y wiki | Astro 7, React 19, MapLibre GL JS 6 | [0003](../adr/0003-motor-de-mapas.md), [0008](../adr/0008-frontend.md) |
| Administración | Alta, edición y revisión | React 19, Vite, Terra Draw | [0008](../adr/0008-frontend.md) |
| API | Lectura pública, escritura y permisos | Node.js 26, Fastify 5, Zod, OpenAPI | [0007](../adr/0007-api.md) |
| Worker | Importaciones y generación de teselas | Node.js 26, pg-boss, tippecanoe | [0004](../adr/0004-teselas-por-epocas.md) |
| Base de datos | Fuente única de verdad | PostgreSQL 18, PostGIS 3.7 | [0006](../adr/0006-base-de-datos-y-tiempo.md) |
| Teselas | Territorios, mapa base y relieve | PMTiles en almacenamiento S3 | [0004](../adr/0004-teselas-por-epocas.md), [0005](../adr/0005-relieve-y-zoom.md) |

La plataforma donde se ejecuta todo está en el [ADR 0010](../adr/0010-plataforma-cloud.md) y en el [diagrama de despliegue](despliegue.md).

## Organización del código

```text
apps/
  web/        Sitio público
  admin/      Panel de administración
  api/        API HTTP
  worker/     Trabajos en segundo plano
packages/
  domain/     Reglas históricas y de tiempo, sin dependencias de infraestructura
  contracts/  Esquemas Zod compartidos por la API y los clientes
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
  C-->>N: polígonos con año inicial y final
  Note over N: Cambiar de año dentro de la época<br/>solo cambia el filtro, sin red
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
  E->>A: publica un territorio
  A->>D: guarda la versión y encola el trabajo
  A-->>E: publicado, mapa en actualización
  W->>D: lee las épocas afectadas
  W->>C: sube ficheros nuevos y después el manifiesto
  Note over C: Un fichero publicado nunca se modifica.<br/>Volver atrás es restaurar el manifiesto
```

Las publicaciones seguidas se agrupan en un solo trabajo. La ficha de la entidad se actualiza al momento, y el mapa cuando termina la generación.

## API

- REST bajo `/v1`, con contrato OpenAPI generado desde los esquemas y publicado.
- Geometrías en GeoJSON y paginación por cursor.
- Lectura sin clave, con límite de peticiones y respuestas que la CDN puede guardar.
- Escritura con clave, que tiene permisos concretos y caducidad.
- Las altas admiten una clave de idempotencia, para que reintentar no duplique datos.
- Las cargas grandes son lotes asíncronos con informe de errores por fila.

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
- Permisos comprobados en la API, no solo en la interfaz.
- Toda escritura queda en el historial con autor, fecha y valor anterior.
- Validación de tamaño y geometría en cada carga, para que un polígono malicioso no bloquee el servidor.
- El texto de la wiki se guarda como contenido estructurado y se limpia al mostrarlo.
- Los secretos viven en la plataforma y no en el repositorio, que es público.

## Límites conocidos

- Un solo servidor es un punto único de fallo. Si cae, el mapa sigue funcionando desde la CDN, pero no las fichas, la búsqueda ni la edición.
- Las costas son las actuales en todas las épocas. Es incorrecto en zonas como la antigua Mesopotamia, y se avisa al usuario.
