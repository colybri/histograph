# Despliegue

Dónde se ejecuta cada componente. La elección de plataforma se explica en el [ADR 0010](../adr/0010-plataforma-cloud.md) y su precio en el [modelo de costes](../costes/README.md).

Este es el diseño previsto. Todavía no hay nada contratado ni desplegado.

## Diagrama

```mermaid
flowchart TB
    visita["Visitante"]
    externo["Cliente de la API pública"]
    admin["Administración"]

    subgraph cf["Cloudflare"]
        cdn["DNS, CDN y TLS"]
        web["Web y panel de administración<br/>archivos estáticos"]
        worker["Worker de teselas"]
        r2pub[("R2 público<br/>teselas, relieve y medios")]
        r2priv[("R2 privado<br/>copias de la base de datos")]
    end

    subgraph vps["VPS de OVHcloud, Docker Compose"]
        proxy["Proxy inverso"]
        api["API<br/>Fastify"]
        ssr["SSR de la wiki<br/>Astro, desde la fase 3"]
        jobs["Proceso de trabajos<br/>genera las teselas"]
        db[("PostgreSQL y PostGIS")]
    end

    subgraph gh["GitHub"]
        actions["Actions<br/>pruebas y despliegue"]
        ghcr["Registro de imágenes"]
    end

    visita --> cdn
    externo --> cdn
    admin --> cdn
    cdn --> web
    cdn --> worker
    cdn -->|medios| r2pub
    worker --> r2pub
    cdn -->|"/api y wiki"| proxy
    proxy --> api
    proxy --> ssr
    ssr --> api
    api --> db
    api -->|sube medios| r2pub
    jobs --> db
    jobs -->|publica teselas| r2pub
    jobs -->|copia diaria| r2priv
    actions --> ghcr
    actions -->|publica| web
    actions -->|despliega por SSH| vps
    ghcr -->|imágenes| vps
```

## Componentes

| Componente | Dónde | Notas |
|---|---|---|
| Web y administración | Cloudflare, archivos estáticos | Sin coste por petición |
| Teselas históricas | R2, un PMTiles por época | 34 épocas, unos 24 MB en total con los datos de Cliopatria |
| Relieve | R2, PMTiles de zoom 0 a 8 | Entre 3 y 4 GB estimados por muestreo |
| Medios | R2 | Se sirven por la CDN, no por el VPS |
| API, trabajos y base de datos | VPS | Imágenes amd64 |
| SSR de la wiki | VPS, desde la fase 3 | Páginas guardadas en la CDN |

## Memoria en el VPS de 4 GB

Reparto inicial propuesto, sin medir. Se fija con límites en Docker Compose y se ajusta con datos reales.

| Proceso | Límite |
|---|---:|
| Sistema y Docker | 500 MB |
| PostgreSQL y PostGIS | 1.300 MB |
| Proceso de trabajos | 1.000 MB |
| API | 400 MB |
| SSR, desde la fase 3 | 400 MB |
| Proxy inverso | 100 MB |
| **Total** | **3.700 MB** |

Las teselas se regeneran de una en una. Si el proceso no cabe en 1 GB, se puede ejecutar en GitHub Actions y publicar el resultado en R2.

## Publicación de cambios

1. GitHub Actions pasa las pruebas y construye las imágenes.
2. Las imágenes se guardan en el registro de GitHub con la referencia del commit.
3. Actions publica la web en Cloudflare.
4. Actions entra por SSH en el VPS, descarga las imágenes, aplica las migraciones y reinicia los servicios.
5. Para volver atrás se despliega la imagen anterior. Las migraciones deben ser compatibles con la versión previa.

## Seguridad

- El cortafuegos del VPS solo acepta tráfico web desde las direcciones de Cloudflare. SSH solo admite clave.
- PostgreSQL no se expone a internet.
- Los secretos están en GitHub Actions y en un archivo del servidor que no se versiona.
- Las claves de R2 se separan: una para publicar teselas y medios, y otra para las copias.

## Copias y recuperación

- Copia diaria de la base de datos en el R2 privado, con 7 días de retención. OVHcloud añade una copia semanal del servidor.
- Se puede perder como máximo un día de cambios.
- La recuperación consiste en crear un VPS, levantar Docker Compose, restaurar la última copia y cambiar el DNS. Hay que ensayarla antes de publicar y anotar cuánto tarda.

## Entornos

| Entorno | Dónde | Coste |
|---|---|---|
| Local | Docker Compose, con un almacén compatible con S3 | 0 € |
| Vista previa de la web | Cloudflare, plan gratuito | 0 € |
| Producción | VPS y Cloudflare | Desde la publicación |
