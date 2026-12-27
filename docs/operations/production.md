# Producción

Qué hay que contratar y configurar, una sola vez, para que cada cambio de `main` se publique solo. Mientras no exista la variable `DOMAIN` en GitHub, no se despliega nada.

El diseño está en [despliegue](../architecture/deployment.md), y los motivos, en el [ADR 0010](../adr/0010-cloud-platform.md).

## Qué se contrata

Precios sin IVA, leídos el 27-12-2026. Hay que confirmarlos en el carrito.

| Qué | Dónde | Precio |
| --- | --- | --- |
| VPS-1 sin permanencia, con Ubuntu 24.04 | [OVHcloud](https://www.ovhcloud.com/en-ie/vps/) | Unos 4,49 € al mes, o 3,81 € comprometiendo 12 meses |
| Dominio `.org` | [Cloudflare Registrar](https://www.cloudflare.com/application-services/products/registrar/buy-org-domains) | 8,50 USD el primer año y 11,20 USD los siguientes |
| CDN, web, panel, túnel y copias | Cloudflare, plan gratuito | 0 € hasta 10 GB de ficheros. R2 pide una tarjeta |

Con IVA son unos 6,50 € al mes, sin permanencia. El Premium Backup de OVHcloud no hace falta, porque las copias van a Cloudflare.

## Configuración

### 1. Clave para el servidor

En tu equipo:

```bash
ssh-keygen -t ed25519 -N "" -C histograph-deploy -f histograph-deploy
```

Al pedir el VPS se pega el contenido de `histograph-deploy.pub`. El otro fichero, `histograph-deploy`, es secreto.

Cuando el servidor esté listo, este comando muestra su identificación:

```bash
ssh-keyscan -t ed25519 DIRECCIÓN_DEL_SERVIDOR
```

### 2. Cloudflare

1. **Dominio.** Cómpralo en Domain Registration.
2. **R2.** Crea los buckets `histograph-backups` y `histograph-tiles`, con jurisdicción automática, y un token de API de R2 con permiso *Object Read & Write* solo para ellos.
3. **Túnel.** En Zero Trust > Networks, crea un túnel de tipo Cloudflared llamado `histograph` y copia su token. No hay que instalar nada. En su configuración, añade el nombre público `api.TU_DOMINIO` con el servicio `http://api:3000`.
4. **Token de la cuenta.** Créalo con la plantilla *Edit Cloudflare Workers*, limitado a tu cuenta y a tu dominio.
5. **Regla de caché.** Para `api.TU_DOMINIO` y las rutas que empiecen por `/graphql/queries/`: apta para la caché, y duración según la cabecera de la respuesta. Deja «Always Online» apagado. El motivo está en la [prueba de la API](../trials/api-cache.md).

### 3. GitHub

En [Settings > Environments](https://github.com/colybri/histograph/settings/environments), crea `production` y permite solo la rama `main`. Dentro, añade estos secretos:

| Secreto | Valor |
| --- | --- |
| `SSH_KEY` | El contenido de `histograph-deploy` |
| `POSTGRES_PASSWORD` | Una contraseña nueva, con `openssl rand -hex 32`. No se cambia después del primer despliegue |
| `AUTH_SECRET` | Otra clave nueva, con `openssl rand -hex 32`. Firma las sesiones del panel: al cambiarla se cierran todas |
| `TUNNEL_TOKEN` | El token del túnel |
| `R2_ACCESS_KEY` y `R2_SECRET_KEY` | Las dos claves del token de R2 |
| `CLOUDFLARE_API_TOKEN` | El token de la cuenta |

En [Settings > Secrets and variables > Actions > Variables](https://github.com/colybri/histograph/settings/variables/actions), añade estas variables. `DOMAIN` va la última, porque es la que activa el despliegue:

| Variable | Valor |
| --- | --- |
| `SERVER` | `ubuntu@DIRECCIÓN_DEL_SERVIDOR` |
| `SSH_HOST_KEY` | Lo que muestra `ssh-keyscan` después de la dirección: `ssh-ed25519 AAAA…` |
| `CLOUDFLARE_ACCOUNT_ID` | El identificador de la cuenta de Cloudflare |
| `DOMAIN` | El dominio, sin `https://` |

El siguiente cambio que se fusione se publica solo.

## Primer administrador

Después del primer despliegue, esta orden en el servidor muestra el enlace para elegir la contraseña del panel. También sirve si nadie puede entrar:

```bash
sudo sh -c 'cd /opt/histograph && VERSION=$(cat current) docker compose exec api node apps/api/src/add-admin.ts tu@correo TuNombre'
```

## Si algo falla

- **Un despliegue falla.** Si la versión nueva no arranca, vuelve sola la anterior. El motivo está en [Actions](https://github.com/colybri/histograph/actions/workflows/deploy.yml).
- **Hay que volver atrás.** En [Deploy](https://github.com/colybri/histograph/actions/workflows/deploy.yml), pulsa *Run workflow* y pega el hash completo de un commit ya desplegado. Las migraciones no se deshacen: por eso son siempre compatibles con la versión anterior.
- **Llega un correo de «Monitor production».** La web, la API o la copia diaria fallan. El registro dice cuál.
- **Hay que recuperar la base de datos.** En el servidor, esta orden crea una base de datos nueva con la última copia, sin tocar la actual:

  ```bash
  sudo sh -c 'cd /opt/histograph && VERSION=$(cat current) docker compose exec backup restore.sh histograph_restored'
  ```

GitHub desactiva las tareas programadas de un repositorio público tras 60 días sin actividad. Si pasa, avisa por correo, y se reactivan desde Actions.
