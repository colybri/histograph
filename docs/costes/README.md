# Modelo de costes

[modelo-costes.xlsx](modelo-costes.xlsx) compara nueve plataformas en tres escenarios. La opción elegida se justifica en el [ADR 0010](../adr/0010-plataforma-cloud.md).

## Resultado con los supuestos actuales

Coste mensual de OVHcloud y Cloudflare, con dominio:

| Escenario | Sesiones al mes | Sin IVA | Con IVA (21 %) |
|---|---:|---:|---:|
| Desarrollo, si se contrata ya el servidor | 500 | 5,42 € | 6,56 € |
| Lanzamiento | 10.000 | 5,88 € | 7,11 € |
| Crecimiento | 200.000 | 19,92 € | 24,10 € |

El tráfico y el tamaño de los medios son estimaciones sin datos reales.

## Cómo usarlo

1. En **Supuestos**, cambia las celdas amarillas: sesiones, tamaño de los medios, zoom, IVA o precio de tu hora.
2. En **Resumen**, elige el escenario y mira el ranking.
3. En **Costes** está el desglose de cada plataforma, y en **Uso** el coste de cada nivel de zoom.

## Cómo mantenerlo

- Los precios están en la hoja **Precios**, con fuente y fecha de lectura. Revísalos antes de contratar y cada tres meses.
- Tras la publicación, sustituye los supuestos por los datos de Cloudflare y del servidor.
- Si un cambio de precios altera la recomendación, actualiza el ADR 0010.
