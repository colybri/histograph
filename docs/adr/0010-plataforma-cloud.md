# ADR 0010: OVHcloud y Cloudflare como plataforma

- Estado: propuesto
- Fecha: 2026-12-27
- Relacionado: [diagrama de despliegue](../arquitectura/despliegue.md), [modelo de costes](../costes/README.md)

## Contexto

Histograph necesita la plataforma más barata posible que ejecute una API, un proceso de trabajos y PostgreSQL con PostGIS, y que sirva teselas, relieve y medios pesados (modelos 3D, imágenes, timelapses). El proyecto lo mantiene una sola persona y todavía no hay datos de tráfico.

El tráfico de salida es lo que más encarece una web de mapas al crecer, así que pesa más que el precio del servidor.

## Decisión

1. **Un VPS de OVHcloud** (VPS-1: 2 vCores, 4 GB de RAM, 40 GB NVMe) con Docker Compose para la API, el proceso de trabajos y PostgreSQL/PostGIS.
2. **Cloudflare** para DNS, CDN, web estática (Workers Static Assets) y almacenamiento de objetos (R2), que no cobra la salida de datos.
3. **Un Worker** lee las teselas de los archivos PMTiles en R2 y las deja en caché. Hace falta porque la caché de Cloudflare no admite archivos de más de 512 MB en los planes que no son Enterprise.
4. **No contratar nada hasta publicar.** El desarrollo se hace en local con el mismo Docker Compose, y la web estática cabe en el plan gratuito de Cloudflare.
5. **Pago mensual sin compromiso** (4,49 €/mes). El compromiso de 12 meses lo baja a 3,81 €/mes; se valora cuando la web lleve unos meses estable.

## Opciones consideradas

Coste mensual con IVA del 21 % según los supuestos del [modelo](../costes/modelo-costes.xlsx), con precios leídos el 27-12-2026.

| Opción | Lanzamiento (10.000 sesiones) | Crecimiento (200.000 sesiones) | Motivo |
|---|---:|---:|---|
| **OVHcloud VPS + Cloudflare** | **7,11 €** | **24,10 €** | Elegida |
| Oracle Always Free + Cloudflare | 1,68 € | 13,83 € | Oracle redujo el plan a la mitad en 2026 y puede retirar servidores inactivos |
| Hetzner + Cloudflare | 9,53 € | 27,13 € | Los planes baratos (CX23 y CAX11) figuran como no disponibles |
| Neon + Cloud Run + Cloudflare | 14,95 € | 66,45 € | La mejor alternativa sin servidor propio: 1,16 € al mes en desarrollo |
| Google Cloud | 20,59 € | 148,94 € | Cobra la salida de datos |
| Azure | 23,57 € | 148,59 € | Cobra la salida de datos y la base de datos es más cara |
| AWS | 29,53 € | 168,20 € | Servidor más caro y salida de datos de pago a partir de 1 TB |
| Supabase + Cloud Run + Cloudflare | 30,45 € | 52,94 € | El plan de pago parte de 25 USD al mes |
| Fly.io + Cloudflare | 54,13 € | 69,55 € | La base de datos gestionada cuesta 38 USD al mes |

## Consecuencias

A favor:

- El gasto es casi fijo: un pico de visitas no dispara la factura de tráfico.
- Docker Compose, PostgreSQL y la API S3 de R2 funcionan en otros proveedores, así que cambiar de servidor consiste en restaurar una copia y mover el DNS.

En contra:

- Hay un único servidor. Si cae, dejan de funcionar la API y la administración. El mapa ya publicado sigue disponible, porque la web y las teselas están en Cloudflare.
- Las actualizaciones de seguridad y las copias son responsabilidad nuestra. El modelo permite dar un precio a esas horas.
- El Worker es específico de Cloudflare, aunque es pequeño y sustituible.
- 4 GB de RAM obligan a limitar la memoria de cada contenedor.

## Cuándo revisar esta decisión

- La memoria del VPS supera el 80 % de forma sostenida: pasar a VPS-2 (8 GB, 8,49 €/mes sin IVA).
- Las teselas superan 100.000 peticiones en un día: activar Workers de pago (5 USD/mes).
- Hace falta alta disponibilidad: evaluar una base de datos gestionada.
- Cambian los precios. En 2026 subieron varios proveedores, así que hay que revisar la hoja Precios antes de contratar.

## Fuentes

- OVHcloud: [precios oficiales desde](https://www.ovhcloud.com/en-ie/vps/), [mensual sin compromiso y a 12 meses](https://www.vpnsmith.com/en/blog/contabo-vs-hetzner-vs-ovh-vps-vpn-2026). El precio mensual procede de terceros: hay que confirmarlo al contratar.
- Hetzner: [precios](https://docs.hetzner.com/general/infrastructure-and-availability/price-adjustment/), [disponibilidad](https://www.hetzner.com/cloud/cost-optimized)
- Oracle: [límites y retirada de servidores inactivos](https://docs.oracle.com/en-us/iaas/Content/FreeTier/resourceref.htm), [recorte de 2026](https://www.infoq.com/news/2026/07/oracle-cloud-free-tier-limits/)
- Cloudflare: [R2](https://developers.cloudflare.com/r2/pricing/), [Workers](https://developers.cloudflare.com/workers/platform/pricing/), [límite de caché](https://developers.cloudflare.com/cache/concepts/default-cache-behavior)
- El resto está en la hoja Precios del modelo, con enlace y fecha.
