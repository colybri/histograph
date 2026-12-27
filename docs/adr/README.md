# Decisiones de arquitectura (ADR)

Un ADR recoge una decisión difícil de revertir, sus alternativas y sus consecuencias. Usa la [plantilla](template.md) y el número siguiente.

Un ADR pasa de **propuesto** a **aceptado** cuando Mario confirma la decisión, y entra en `main` con su pull request. Después no se reescribe: si la decisión cambia, otro ADR lo sustituye y ambos se enlazan.

| ADR | Decisión | Estado |
| --- | --- | --- |
| [0001](0001-record-decisions.md) | Registrar las decisiones como ADR en el repositorio | Aceptado |
| [0002](0002-monorepo-and-modular-monolith.md) | Monorepo en TypeScript y monolito modular | Aceptado |
| [0003](0003-map-engine.md) | MapLibre GL JS como motor de mapas | Aceptado |
| [0004](0004-tiles-by-epoch.md) | Teselas estáticas de territorios, divididas por épocas | Aceptado |
| [0005](0005-relief-and-zoom.md) | Relieve propio y zoom máximo 8 | Aceptado |
| [0006](0006-databases-and-time.md) | PostgreSQL con PostGIS, y Neo4j para las genealogías | Aceptado |
| [0007](0007-api.md) | API GraphQL con Fastify | Aceptado |
| [0008](0008-frontend.md) | Astro para la web y React para el mapa y la administración | Aceptado |
| [0009](0009-data-sources.md) | Cliopatria como fuente principal de territorios | Aceptado |
| [0010](0010-cloud-platform.md) | OVHcloud y Cloudflare como plataforma | Aceptado |
| [0011](0011-quality-process.md) | Integración continua sobre una rama principal | Aceptado |
| [0012](0012-local-environment.md) | Entorno local en Docker con Makefile | Aceptado |
| [0013](0013-changes-as-proposals.md) | Los cambios se guardan como propuestas | Sustituido por el 0014 |
| [0014](0014-own-data-model.md) | Modelo de datos propio, con una sola importación | Aceptado |
| [0015](0015-graph-in-step.md) | PostgreSQL manda, y Neo4j se actualiza a la vez | Aceptado |
