# Entorno local

Todo se ejecuta en Docker. Solo hacen falta Docker con Compose y `make`.

```bash
make up
make seed
make relief
```

La primera vez descarga las imágenes, crea `.env` y espera a que cada servicio esté listo. `make seed` carga los datos históricos y publica el mapa: tarda uno o dos minutos y solo importa la primera vez. `make relief` añade las montañas y solo hace falta una vez. Después, el mapa está en `http://localhost:4321`. `make` a secas muestra las órdenes disponibles.

| Orden | Qué hace |
| --- | --- |
| `make up` | Levanta todo y espera a que esté listo |
| `make dev` | Como `make up`, y además recarga la web, el panel, la API y el worker al editar el código |
| `make down` | Lo para todo y conserva los datos |
| `make restart` | Para y vuelve a levantar |
| `make status` | Muestra los servicios y sus puertos |
| `make logs` | Sigue los registros. `make logs s=db` muestra un solo servicio |
| `make psql` | Abre una consola de la base de datos |
| `make admin email=tu@correo name=Nombre` | Añade a un administrador del panel y muestra el enlace para elegir su contraseña. Si ya existe, le da un enlace nuevo |
| `make migrate` | Aplica las migraciones pendientes. `make up` ya lo hace |
| `make arrange email=tu@correo` | Publica, en nombre de ese administrador, lo decidido sobre los [estados importados](../data/sources.md#ordenar-los-estados-importados): cuáles son uno solo y cuáles son regiones. Basta con una vez |
| `make seed` | Llena una base vacía con los datos históricos, comprueba su calidad y publica las teselas del mapa. Si ya está llena, solo vuelve a publicarlas |
| `make relief` | Descarga el relieve y lo publica hasta el zoom 6. Con `zoom=8` llega hasta el máximo del mapa |
| `make backup` | Copia la base de datos al almacén `backups` |
| `make restore to=nombre` | Restaura la última copia en una base de datos nueva. Con `copy=fichero.dump` se elige otra |
| `make test` | Comprueba PostGIS, las fechas a. C., la restricción de solapes, los almacenes de ficheros, que las aplicaciones se comunican y que una copia de seguridad se restaura entera |
| `make reset` | Borra los datos locales, después de preguntar |

`make seed` descarga unos 70 MB la primera vez y los guarda. Cada fichero tiene su huella en `data/`: si el original cambia, la importación se detiene en lugar de cargar otra cosa. Los avisos que muestra señalan cambios bruscos o huecos que conviene revisar, y no impiden publicar. Si la importación falla a medias, se puede repetir. Una vez completa, los datos ya no se importan más: para empezar de cero, `make reset`, que borra también lo editado en el panel.

`make relief` descarga 278 MB y tarda unos minutos. Hasta el zoom 8 son 3,2 GB y mucho más tiempo, así que en local basta con el 6: más cerca, el mapa amplía el último nivel que tiene. Sin relieve el mapa también funciona.

## Entrar en el panel

```bash
make admin email=tu@correo name=TuNombre
```

Abre el enlace que muestra, elige una contraseña y entra. El panel está en `http://localhost:5173`: con `127.0.0.1` las sesiones no funcionan. A las demás personas se las añade desde el propio panel.

## Servicios

| Servicio | Imagen | Dirección | Para qué |
| --- | --- | --- | --- |
| `web` | `Dockerfile` | `http://localhost:4321` | Sitio público |
| `admin` | `Dockerfile` | `http://localhost:5173` | Panel de administración |
| `api` | `Dockerfile` | `http://localhost:3000/graphql` | API GraphQL |
| `worker` | `Dockerfile` | – | Lleva al mapa los cambios publicados en el panel |
| `db` | `postgis/postgis:18-3.7` | `localhost:5432` | PostgreSQL con PostGIS |
| `storage` | `chrislusf/seaweedfs:4.59` | `http://localhost:8333` | Ficheros por S3, con los almacenes `tiles`, `media` y `backups` |

Los puertos solo escuchan en tu propia máquina. Las credenciales y los puertos están en `.env`, y los valores iniciales sirven solo para desarrollo.

Neo4j se añade en la fase 5.

## Migraciones

Cada cambio de la base de datos es un fichero SQL en `packages/db/migrations`, con el número siguiente: `0002_entities.sql`. Las pendientes se aplican juntas en una transacción, así que si una falla no se aplica ninguna.

Una migración fusionada no se modifica ni se deshace: los errores se corrigen con otra nueva. Tiene que ser compatible con la versión anterior del código, que sigue funcionando mientras se despliega.

## Controles de calidad

Los mismos controles del [proceso de calidad](../quality/process.md) se pueden ejecutar antes de abrir un pull request. Necesitan Node.js 26 y pnpm en tu máquina, además de Docker:

```bash
pnpm install
pnpm lint && pnpm lint:docs && pnpm lint:boundaries && pnpm typecheck
pnpm test && pnpm test:integration
pnpm exec playwright install chromium
pnpm build && pnpm test:e2e && pnpm lighthouse
```

Las pruebas del mapa y del acceso al panel usan el entorno local con los datos reales, así que necesitan `make up`, `make seed` y `make relief zoom=4`, que es el relieve con el que se hicieron las capturas:

```bash
pnpm test:local
```

Comparan además el aspecto del mapa con las capturas de `e2e/map/screenshots`. Si un cambio es intencionado, `pnpm test:local --update-snapshots` las actualiza, y el pull request muestra la diferencia.

`pnpm format` corrige el estilo. Al cambiar la API, `pnpm schema:write` actualiza el esquema publicado y los tipos de los clientes, y `pnpm schema:check` avisa si rompe a quien ya lo usa.

Las consultas de la web están en `packages/contracts/queries`, y las del panel, en `packages/contracts/panel`. Tras añadir o cambiar una, `pnpm schema:write` genera sus tipos. Las de la web, además, quedan entre las que la API conoce.

## Problemas frecuentes

- **El puerto está ocupado.** Cambia su puerto en `.env`, por ejemplo `DB_PORT` o `WEB_PORT`, y ejecuta `make up`. En Ubuntu suele deberse a un PostgreSQL instalado en el sistema.
- **Permiso denegado al usar Docker.** Tu usuario debe pertenecer al grupo `docker`. Sigue [los pasos de Docker para Linux](https://docs.docker.com/engine/install/linux-postinstall/).
- **Cambiar las credenciales de la base de datos no tiene efecto.** Solo se aplican al crear el volumen. `make reset` y después `make up` lo crean de nuevo y borran los datos locales.
