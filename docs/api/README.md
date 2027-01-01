# API de escritura

Un programa de fuera puede proponer estados, ciudades, yacimientos, relaciones y nombres. Lo que envía sigue el mismo camino que un cambio del panel: entra en revisión y, cuando se publica, aparece en el mapa.

Todo va por GraphQL, en `POST https://api.TU_DOMINIO/graphql`. En local, `http://localhost:3000/graphql`. El esquema completo está en [`schema.graphql`](../../packages/contracts/schema.graphql).

## Conseguir una clave

Un administrador la crea en el panel, en «Claves de la API». Se ve una sola vez y va en una cabecera:

```http
Authorization: Bearer hg_…
```

- Actúa en nombre de quien la creó. Si esa persona pierde el acceso o el rol necesario, la clave deja de funcionar.
- Caduca, como mucho, al año, y se puede anular en cualquier momento. Lo que ya envió se queda.
- Lo que envía espera revisión, salvo que se creara para publicar sin ella.
- Es secreta: no la pongas en una página web ni en un repositorio.

## Enviar un cambio

```bash
curl https://api.TU_DOMINIO/graphql \
  --header "Authorization: Bearer $HISTOGRAPH_KEY" \
  --json @- <<'EOF'
{
  "query": "mutation ($change: CityChangeInput!, $mine: String) { proposeCityChange(change: $change, idempotencyKey: $mine) { id status } }",
  "variables": {
    "mine": "yacimiento-42",
    "change": {
      "newCity": { "name": "Baelo Claudia", "englishName": "Baelo Claudia" },
      "from": -99,
      "to": 600,
      "longitude": -5.77,
      "latitude": 36.09,
      "since": "OCCUPIED",
      "source": { "title": "Pleiades", "url": "https://pleiades.stoa.org/", "locator": "Baelo" }
    }
  }
}
EOF
```

| Mutación | Qué propone |
| --- | --- |
| `proposeStateChange` | Las fronteras de un estado en unos años, en GeoJSON |
| `proposeCityChange` | Dónde estuvo una ciudad o un yacimiento, y en qué años |
| `proposeRelationChange` | Que dos entidades tuvieron una relación, o que no la tuvieron |
| `proposeNameChange` | Cómo se llamó un estado o una ciudad en unos años |

- **Los años son astronómicos.** El 1 es el 1 d. C., el 0 es el 1 a. C. y el -99 es el 100 a. C. Se incluyen los dos extremos.
- **Lo que ya está en el mapa** se nombra con su `slug`, que da la consulta `search`. Lo nuevo lleva su nombre en español y en inglés.
- **Un yacimiento nuevo** va en `newCity`, con `isSite`. **Una cultura arqueológica nueva** va en `newState`, con `isCulture`. Los dos admiten `description`, que es lo que dirá su ficha.
- **La fuente es obligatoria.**
- **`idempotencyKey` evita duplicados.** Es un identificador tuyo para ese cambio. Si lo repites, recibes el cambio de la primera vez, sin modificarlo.

## Enviar un fichero

Con muchos cambios es más cómodo un fichero. Se envía tal cual, por HTTP:

```bash
curl "https://api.TU_DOMINIO/batches?name=ciudades.csv" \
  --header "Authorization: Bearer $HISTOGRAPH_KEY" \
  --header "Content-Type: text/csv" \
  --header "Idempotency-Key: ciudades-2026-12" \
  --data-binary @ciudades.csv
```

La respuesta trae un `id` en cuanto llega el fichero, que se lee después. Hay que preguntar hasta que `status` deje de ser `WAITING`:

```graphql
{
  batch(id: "…") {
    status
    total
    errors { row column problem message }
  }
}
```

- `DONE`: todos sus cambios están guardados.
- `FAILED`: alguna fila tiene un error, así que **no se ha guardado ninguna**. Se corrige y se envía entero otra vez, con otra `Idempotency-Key`.

Lo que envía un programa entra en revisión, o se publica si su clave lo permite. Un administrador publica, rechaza o quita del mapa todos los cambios del fichero a la vez, o uno a uno.

### Desde el panel

Un miembro del panel puede hacerlo en «Cambios» > «Importar ficheros», y no hace falta que las columnas se llamen como aquí. Arrastra uno o varios ficheros, dice qué lleva cada columna y ve el resultado en el mapa, con su línea temporal. Lo que guarda se queda como borradores. La misma pantalla trae las instrucciones, los ejemplos y el buscador de `slug`.

### Formatos

| Formato | `Content-Type` | Para qué | Ejemplos |
| --- | --- | --- | --- |
| GeoJSON | `application/geo+json` | Estados, culturas y regiones, con un polígono por fila. Ciudades y yacimientos, con un punto. Rutas, con una o varias líneas | [estados.geojson](../../apps/admin/public/ejemplos/estados.geojson), [etapas.geojson](../../apps/admin/public/ejemplos/etapas.geojson), [regiones.geojson](../../apps/admin/public/ejemplos/regiones.geojson), [yacimientos.geojson](../../apps/admin/public/ejemplos/yacimientos.geojson), [rutas.geojson](../../apps/admin/public/ejemplos/rutas.geojson) |
| CSV | `text/csv` | Ciudades, yacimientos y relaciones | [ciudades.csv](../../apps/admin/public/ejemplos/ciudades.csv), [relaciones.csv](../../apps/admin/public/ejemplos/relaciones.csv) |

Caben 2000 filas y 20 MB. En un GeoJSON, las columnas son las propiedades de cada elemento.

| Columna | Qué lleva |
| --- | --- |
| `slug` | El identificador de lo que ya está en el mapa. En una relación, el de quien la tiene |
| `name`, `englishName`, `wikidataId` | Los nombres de lo que es nuevo, en lugar de `slug`. `wikidataId` es opcional |
| `kind` | Qué es lo nuevo: `state`, `culture` o `region` con un polígono, `city` o `site` con un punto, y `trade`, `military`, `exploration`, `migration`, `cultural`, `road` (transporte y comunicación) o `river` con una línea. Si falta, `state` o `city`. En una ruta es obligatorio |
| `description` | Lo que dirá la ficha de lo que es nuevo. Es opcional |
| `from`, `to` | El primer año y el último |
| `stage`, `stageEnglishName` | La etapa del estado a la que corresponden esas fronteras, en español y en inglés |
| `stageDescription`, `stageFrom`, `stageTo` | Su descripción y sus años. Son opcionales, y sin años valen los de la fila |
| `latitude`, `longitude`, `since` | Para una ciudad o un yacimiento. `since` es `founded`, `recorded`, `occupied`, `person` o `capital` |
| `precision` | Para unas fronteras: `approximate`, `moderate` o `legal` |
| `states` | Para una ruta: los `slug` de sus estados, separados por `\|`. Si un estado es nuevo y viene en el mismo fichero, va su `name` |
| `resource`, `causes` | Para una ruta, opcionales y con los valores separados por `\|`: lo que se llevaba por ella, empezando por lo principal, y las causas de una migración (`climatic`, `economic`, `war` o `forced`) |
| `participants` | Para una ruta: quién más tuvo que ver con ella y no es un estado del mapa, por su nombre en español, separados por `\|`. Una ruta necesita al menos un estado o un participante, salvo un río |
| `subtype`, `otherKinds` | Para una ruta, opcionales: el código o el nombre de uno de los `routeSubtypes` de su clase, y las otras clases a las que pertenece, separadas por `\|` |
| `medium`, `certainty`, `direction`, `importance` | Para una ruta, opcionales e iguales en todas sus líneas: por dónde va (`land`, `sea`, `river` o `rail`), cuánto se sabe del trazado (`known`, `approximate` o `supposed`), el sentido respecto al orden de los puntos (`forward`, `backward`, `both` o `none`) y el grosor, de `1` a `3`. Si faltan: `land`, `approximate`, `none` y `2` |
| `type`, `object`, `holds` | Para una relación: el código de su tipo, que da la consulta `relationTypes`, el `slug` del otro extremo y `false` si no existió |
| `sourceTitle`, `sourceUrl`, `locator` | La fuente. Solo el título es obligatorio |
| `note` | Una nota para quien lo revise |

- **Un estado nuevo con varias fronteras** lleva una fila por cada una, todas con los mismos nombres. Sus etapas se guardan juntas, en un solo cambio.
- **Los años se escriben como `117`, `500 BC` o `500 a. C.`** A diferencia de GraphQL, no se admiten negativos ni el 0, porque cada fichero los usa con un significado distinto.
- Sirve lo que guarda una hoja de cálculo en español: columnas separadas por punto y coma, comas en los decimales y la codificación de Windows.
- Una columna desconocida es un error, para que una errata no pase inadvertida. Solo se ignoran `id` y `fid`, que añaden los programas de mapas.

## Saber qué ha pasado con un cambio

```graphql
{
  proposedChange(id: "…") {
    status
    history { step note at }
  }
}
```

Una clave solo ve los cambios que ha enviado ella. `status` es `REVIEW`, `PUBLISHED`, `REJECTED`, `UNDONE` o `DRAFT`, si alguien lo está corrigiendo en el panel. Si se rechaza, el motivo está en el historial.

## Errores

Vienen en `errors`, con un código en `extensions.code`:

| Código | Qué significa |
| --- | --- |
| `INVALID_KEY` | La clave no existe, ha caducado o está anulada. La respuesta es un 401 |
| `FORBIDDEN` | La clave no permite hacer eso |
| `BAD_INPUT` | Un dato no es válido. El mensaje dice cuál |
| `NOT_ON_MAP` | El estado o la ciudad ya no está en el mapa |
| `QUERY_TOO_EXPENSIVE` | La consulta pide demasiado de una vez |

`POST /batches` responde con `code` y `message`. Si algo falla, no se guarda nada.
