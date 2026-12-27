# Entorno local

Todo se ejecuta en Docker. Solo hacen falta Docker con Compose y `make`.

```bash
make up
```

La primera vez descarga las imágenes, crea `.env` y espera a que cada servicio esté listo. `make` a secas muestra las órdenes disponibles.

| Orden | Qué hace |
| --- | --- |
| `make up` | Levanta todo y espera a que esté listo |
| `make down` | Lo para todo y conserva los datos |
| `make restart` | Para y vuelve a levantar |
| `make status` | Muestra los servicios y sus puertos |
| `make logs` | Sigue los registros. `make logs s=db` muestra un solo servicio |
| `make psql` | Abre una consola de la base de datos |
| `make test` | Comprueba PostGIS, las fechas a. C., la restricción de solapes y los almacenes de ficheros |
| `make reset` | Borra los datos locales, después de preguntar |

`make seed`, que cargará los datos históricos de ejemplo, llega en la fase 1 con el importador.

## Servicios

| Servicio | Imagen | Dirección | Para qué |
| --- | --- | --- | --- |
| `db` | `postgis/postgis:18-3.7` | `localhost:5432` | PostgreSQL con PostGIS y `btree_gist` |
| `storage` | `chrislusf/seaweedfs:4.59` | `http://localhost:8333` | Ficheros por S3, con los almacenes `tiles` y `media` |

Los puertos solo escuchan en tu propia máquina. Las credenciales y los puertos están en `.env`, y los valores iniciales sirven solo para desarrollo.

La web, el panel, la API y el worker todavía no existen. Se añaden a `compose.yaml` en la fase 0, y Neo4j en la fase 5. `make up` los levantará también.

## Problemas frecuentes

- **El puerto está ocupado.** Cambia `DB_PORT` o `S3_PORT` en `.env` y ejecuta `make up`. En Ubuntu suele deberse a un PostgreSQL instalado en el sistema.
- **Permiso denegado al usar Docker.** Tu usuario debe pertenecer al grupo `docker`. Sigue [los pasos de Docker para Linux](https://docs.docker.com/engine/install/linux-postinstall/).
- **Cambiar las credenciales de la base de datos no tiene efecto.** Solo se aplican al crear el volumen. `make reset` y después `make up` lo crean de nuevo y borran los datos locales.
