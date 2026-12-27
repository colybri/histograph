# Cost model

[cost-model.xlsx](cost-model.xlsx) compares nine platforms across three scenarios, with and without Neo4j. It supports [ADR 0010](../adr/0010-cloud-platform.md), which chose OVHcloud and Cloudflare: about €7 a month at launch with VAT, or €12 with Neo4j.

Traffic and media sizes are estimates without real data. Components follow the technologies already selected.

## Using it

1. In **Assumptions**, change the yellow cells: sessions, media size, zoom, VAT or the value of your time.
2. In **Summary**, choose a scenario, decide whether to include Neo4j, and read the ranking.
3. **Costs** breaks each platform down by item, and **Usage** shows the cost of each zoom level.

## Keeping it current

- Unit prices are in **Prices**, with their source and the date they were read. Check them before ordering anything.
- When a component changes, review the blocks that use it in **Costs**.
- After launch, replace the estimates with real figures.
