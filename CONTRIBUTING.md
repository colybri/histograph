# Cómo contribuir

1. Lee el [proceso de calidad](docs/quality/process.md) y el [roadmap](docs/roadmap.md).
2. Crea una rama corta desde `main`, con un solo propósito.
3. Sigue las [reglas para los commits](docs/quality/commits.md) y activa la plantilla con `git config commit.template .gitmessage`.
4. Abre un pull request y completa la plantilla.

Una decisión técnica difícil de revertir necesita un [ADR](docs/adr/README.md). Un dato histórico necesita su [fuente y su licencia](docs/data/sources.md).

## Cambiar el modelo de datos

Todo cambio del modelo lleva su documentación en el mismo pull request. Cuenta como cambio una migración que toque tablas, vistas, columnas o valores permitidos, y también una entidad, una propiedad o una relación nueva, aunque aún no esté programada.

1. Describe en `packages/db/docs/model.json` cada tabla y cada columna nueva, y quita las que ya no existan.
2. En ese mismo fichero, revisa lo que ninguna prueba comprueba:
   - `concepts`: el diagrama de entidades, propiedades y relaciones, y si cada una ya está o falta.
   - `flow`: el recorrido de un dato desde el panel hasta el mapa.
   - `diagrams`: en qué diagrama sale cada tabla.
   - `links`: las columnas que señalan a otra tabla sin clave ajena.
3. Ejecuta `pnpm docs:model`, que escribe [data-model.html](docs/architecture/data-model.html). Necesita Docker. Ábrela y mira que los diagramas se entiendan.
4. Actualiza las reglas en [data-model.md](docs/architecture/data-model.md) y, si cambia lo acordado, el [modelo conceptual](docs/architecture/domain-model.md).

Las pruebas de integración fallan si la página no está al día o si a una tabla o a una columna le falta su descripción.

## Licencia

El proyecto todavía no tiene licencia de código, así que aún no se aceptan contribuciones de terceros.
