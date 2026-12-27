# 0012. Entorno local en Docker con Makefile

- **Estado:** aceptado
- **Fecha:** 2026-12-27

## Contexto

Mario pide que la versión local esté en Docker y se levante fácilmente con un Makefile. La plataforma cloud sigue sin elegir, así que el entorno no puede depender de ningún proveedor.

## Decisión

- Un único `compose.yaml` describe todos los servicios, y el `Makefile` es la forma de usarlo.
- Las imágenes llevan la versión fijada. La de la base de datos es la prevista para producción.
- **SeaweedFS** ofrece en local la misma interfaz S3 que habrá en la nube, para teselas y medios.
- `make test` comprueba aquello de lo que depende el proyecto, y no solo que los contenedores estén en marcha.
- Las aplicaciones se añaden en la fase 0, y Neo4j en la fase 5.

## Alternativas

- **Instalar PostgreSQL y Node.js en cada máquina.** Las versiones acaban siendo distintas y la puesta en marcha es más larga.
- **MinIO.** Su edición comunitaria [ya no se mantiene](https://glukhov.org/data-infrastructure/object-storage/minio-dead/) ni publica imágenes.
- **RustFS y Garage.** Son opciones válidas y más ligeras. RustFS es más reciente, y Garage exige más configuración inicial.
- **Una carpeta sin S3.** Es más simple, pero el código de subida solo se probaría de verdad en producción.

## Consecuencias

Empezar a trabajar requiere una sola orden, y Docker pasa a ser un requisito. La imagen oficial de PostGIS solo existe para amd64: funciona de forma nativa en el equipo de Mario, y en un Mac con chip Apple iría emulada. La recarga del código al editar se resuelve al añadir las aplicaciones.
