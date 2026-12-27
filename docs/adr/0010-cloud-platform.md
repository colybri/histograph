# 0010. Plataforma cloud

- **Estado:** propuesto
- **Fecha:** 2026-12-27

Mario todavía no ha elegido plataforma. Este documento recoge la comparación y una recomendación para decidir.

## Contexto

Ya están elegidas las tecnologías de cada componente, que era la condición para comparar plataformas:

| Componente | Necesita |
| --- | --- |
| Web en Astro | Alojamiento estático en la fase 1 y un proceso Node.js desde la fase 3 |
| Panel en React | Alojamiento estático |
| API con Node.js 26, Fastify y GraphQL | Un contenedor siempre activo |
| Worker con tippecanoe | Un contenedor con picos de CPU y memoria |
| PostgreSQL 18 con PostGIS 3.7 | Disco persistente. La imagen oficial solo existe para amd64 |
| Neo4j Community, para genealogías | Al menos 2 GB de RAM, 2 vCPU y 10 GB de disco |
| Teselas, relieve y medios | Almacenamiento compatible con S3 y una CDN |

Neo4j se propone para la fase 5, sin confirmar. Por eso el coste se da sin él y con él.

Lo que más encarece una web de mapas al crecer es la salida de datos, así que pesa más que el precio del servidor. El proyecto lo mantiene una sola persona.

## Decisión

Se recomienda **un VPS de OVHcloud con Docker Compose y Cloudflare delante**, con R2 para teselas, relieve y medios.

- **Hasta la fase 5:** VPS-1, con 2 vCores y 4 GB de RAM.
- **Con Neo4j:** VPS-2, con 4 vCores y 8 GB de RAM.
- **Sin compromiso de permanencia** al principio.
- **Sin contratar nada** hasta que haya algo que publicar.

## Alternativas

Coste al mes con IVA del 21 %, según el [modelo](../costs/README.md) y precios leídos el 27-12-2026. El lanzamiento supone 10.000 sesiones al mes, y el crecimiento, 200.000.

| Opción | Lanzamiento sin Neo4j | Lanzamiento con Neo4j | Crecimiento sin Neo4j | Crecimiento con Neo4j |
| --- | ---: | ---: | ---: | ---: |
| Oracle Always Free + Cloudflare | 1,68 € | 1,68 € | 13,83 € | 13,83 € |
| **OVHcloud VPS + Cloudflare** | **7,11 €** | **11,95 €** | **24,10 €** | **28,64 €** |
| Hetzner + Cloudflare | 8,92 € | 12,55 € | 24,71 € | 33,78 € |
| Neon + Cloud Run + Cloudflare | 14,95 € | 14,95 € | 66,45 € | 140,78 € |
| Google Cloud | 20,59 € | 20,59 € | 148,94 € | 223,27 € |
| Azure | 23,57 € | 23,57 € | 148,59 € | 222,92 € |
| AWS | 29,53 € | 52,16 € | 168,20 € | 213,46 € |
| Supabase + Cloud Run + Cloudflare | 30,45 € | 30,45 € | 52,94 € | 127,27 € |
| Fly.io + Cloudflare | 54,13 € | 54,13 € | 69,55 € | 143,88 € |

- **Oracle Always Free.** Es la más barata. Sus servidores gratuitos de este tamaño son ARM, así que habría que mantener una imagen propia de PostGIS. Además, Oracle redujo el plan a la mitad en 2026 y puede retirar servidores inactivos.
- **Hetzner.** Cuesta algo más, y CX23 y CX33 figuran como no disponibles.
- **Neon, Supabase, Google Cloud, Azure y Fly.io.** Quitan mantenimiento, pero Neo4j pasaría a AuraDB, un servicio aparte. Es gratis hasta 200.000 nodos y 400.000 relaciones, aunque se pausa sin uso; después cuesta unos 66 USD al mes.
- **AWS.** El servidor equivalente es mucho más caro, y cobra la salida de datos a partir de 1 TB.

## Consecuencias

- El gasto es casi fijo, porque R2 no cobra la salida de datos.
- Añadir Neo4j en el lanzamiento sube la factura unos 5 € al mes.
- Hay un solo servidor. Si cae, el mapa sigue visible desde la CDN, pero no la API, la wiki sin caché ni el panel.
- Las actualizaciones, las copias y la vigilancia son nuestras.
- Los contenedores, PostgreSQL y el almacenamiento S3 permiten cambiar de proveedor.
- GraphQL solo aprovecha la CDN con consultas guardadas y enviadas por GET. Sin eso, todas las consultas llegan al servidor. En el VPS no cambia el precio, pero sí la carga.

Falta comprobar dos cosas antes de contratar:

- **Que 4 GB bastan** para la API, el worker y PostgreSQL. Es un presupuesto, no una medida. Si no bastan, se empieza por el VPS-2 y el lanzamiento cuesta 11,95 €.
- **El precio mensual de OVHcloud**, que procede de webs de terceros.

La decisión se revisa si la memoria supera el 80 % de forma sostenida, si hace falta alta disponibilidad o si cambian los precios.

## Fuentes

- OVHcloud: [precios oficiales «desde»](https://www.ovhcloud.com/en-ie/vps/), [mensual y a 12 meses](https://www.vpnsmith.com/en/blog/contabo-vs-hetzner-vs-ovh-vps-vpn-2026)
- Hetzner: [precios](https://docs.hetzner.com/general/infrastructure-and-availability/price-adjustment/), [disponibilidad](https://www.hetzner.com/cloud/cost-optimized)
- Oracle: [límites y servidores inactivos](https://docs.oracle.com/en-us/iaas/Content/FreeTier/resourceref.htm), [recorte de 2026](https://www.infoq.com/news/2026/07/oracle-cloud-free-tier-limits/)
- Cloudflare: [R2](https://developers.cloudflare.com/r2/pricing/), [Workers](https://developers.cloudflare.com/workers/platform/pricing/)
- Neo4j: [requisitos](https://neo4j.com/docs/operations-manual/current/installation/requirements), [precios de AuraDB](https://neo4j.com/pricing/)
- PostGIS: [imágenes oficiales](https://hub.docker.com/r/postgis/postgis/tags)
- El resto de precios está en la hoja Prices del modelo, con su enlace y su fecha.
