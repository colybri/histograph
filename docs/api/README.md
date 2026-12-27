# API de escritura

Un programa de fuera puede proponer estados, ciudades y relaciones. Lo que envía sigue el mismo camino que un cambio del panel: entra en revisión y, cuando se publica, aparece en el mapa.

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
| `proposeCityChange` | Dónde estuvo una ciudad, y en qué años |
| `proposeRelationChange` | Que dos entidades tuvieron una relación, o que no la tuvieron |

- **Los años son astronómicos.** El 1 es el 1 d. C., el 0 es el 1 a. C. y el -99 es el 100 a. C. Se incluyen los dos extremos.
- **Lo que ya está en el mapa** se nombra con su `slug`, que da la consulta `search`. Lo nuevo lleva su nombre en español y en inglés.
- **La fuente es obligatoria.**
- **`idempotencyKey` evita duplicados.** Es un identificador tuyo para ese cambio. Si lo repites, recibes el cambio de la primera vez, sin modificarlo.

## Saber qué ha pasado con él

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

Si algo falla, no se guarda nada.
