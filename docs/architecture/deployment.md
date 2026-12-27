# Deployment

Where each component would run in production. The provider is not chosen yet: see [ADR 0010](../adr/0010-cloud-platform.md). Nothing is deployed.

The local version runs in containers and has its own guide: [local environment](../development/local-environment.md).

## Diagram

```mermaid
flowchart TB
    visitor["Visitor"]
    external["Public API client"]
    editor["Editor"]

    subgraph edge["CDN and object storage"]
        cdn["DNS, CDN and TLS"]
        web["Site and admin panel<br/>static files"]
        public[("Public storage<br/>tiles, relief and media")]
        private[("Private storage<br/>database backups")]
    end

    subgraph runtime["Container runtime"]
        api["API"]
        ssr["Wiki rendering<br/>from phase 3"]
        worker["Worker<br/>generates tiles"]
        db[("PostgreSQL and PostGIS")]
    end

    subgraph gh["GitHub"]
        actions["Actions<br/>checks and deployment"]
        registry["Container registry"]
    end

    visitor --> cdn
    external --> cdn
    editor --> cdn
    cdn --> web
    cdn --> public
    cdn --> api
    cdn --> ssr
    ssr --> api
    api --> db
    api -->|uploads media| public
    worker --> db
    worker -->|publishes tiles| public
    db -->|daily backup| private
    actions --> registry
    actions -->|publishes| web
    registry -->|images| runtime
```

"Container runtime" may end up as one server with Docker Compose or as managed services. The components stay the same.

## What each component needs

Estimates from the proposed architecture. Measure them before choosing a provider.

| Component | Needs | Size |
| --- | --- | --- |
| Site and admin panel | Static hosting behind a CDN | Small |
| Historical tiles | S3-compatible storage with range requests | About 24 MB with Cliopatria data |
| Relief | S3-compatible storage with range requests | 3 to 4 GB up to zoom 8 |
| Media | S3-compatible storage | 1 GB at first, 20 to 100 GB later |
| API | One container | Memory not measured |
| Worker | One container, used in bursts | Memory not measured |
| Database | PostgreSQL with PostGIS | Under 2 GB at first, up to 10 GB |

## Releasing a change

1. GitHub Actions runs the checks and builds the images.
2. Images are stored in the registry, tagged with the commit.
3. Migrations run before the new version starts, and stay compatible with the previous one.
4. The site is published and the containers are replaced.
5. Rolling back means deploying the previous image.

## Requirements for any provider

- The database is not reachable from the internet.
- Secrets live in the platform, never in the repository.
- Publishing files and writing backups use separate credentials.
- The database is backed up daily and kept for 7 days, so at most one day of changes is lost.
- Restoring a backup is rehearsed before the site goes public.

## Environments

| Environment | Where | Status |
| --- | --- | --- |
| Local | Containers | See the [guide](../development/local-environment.md) |
| Production | To be decided in [ADR 0010](../adr/0010-cloud-platform.md) | Pending |
