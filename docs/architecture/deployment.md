# Deployment

Where each component will run in production: one OVHcloud VPS with Cloudflare in front. The reasons are in [ADR 0010](../adr/0010-cloud-platform.md). Nothing is ordered or deployed yet: the [production guide](../operations/production.md) lists what to order and configure.

The local version runs in containers and has its own guide: [local environment](../development/local-environment.md).

## Diagram

```mermaid
flowchart TB
    visitor["Visitor"]
    external["Public API client"]
    editor["Editor"]

    subgraph edge["Cloudflare"]
        cdn["DNS, CDN and TLS"]
        web["Site and admin panel<br/>static files"]
        tileworker["Tile Worker<br/>reads PMTiles"]
        public[("Public R2<br/>tiles, relief and media")]
        private[("Private R2<br/>database backups")]
    end

    subgraph runtime["OVHcloud VPS, Docker Compose"]
        proxy["Cloudflare tunnel"]
        api["API<br/>GraphQL"]
        ssr["Wiki rendering<br/>from phase 3"]
        worker["Worker<br/>generates tiles"]
        db[("PostgreSQL and PostGIS")]
        neo[("Neo4j, genealogies<br/>from phase 5")]
    end

    subgraph gh["GitHub"]
        actions["Actions<br/>checks and deployment"]
        registry["Container registry"]
    end

    visitor --> cdn
    external --> cdn
    editor --> cdn
    cdn --> web
    cdn -->|tiles| tileworker
    tileworker --> public
    cdn -->|media| public
    cdn <--> proxy
    proxy --> api
    proxy --> ssr
    ssr --> api
    api --> db
    api -->|uploads media| public
    api --> neo
    worker --> db
    worker -->|copies genealogies| neo
    worker -->|publishes tiles| public
    db -->|daily backup| private
    actions --> registry
    actions -->|publishes| web
    registry -->|images| runtime
```

The tile Worker is needed because Cloudflare does not cache files over 512 MB outside its Enterprise plan, and the relief file is larger.

Neo4j is drawn as a copy derived from PostgreSQL, which can be rebuilt and so needs no backup. [ADR 0015](../adr/0015-graph-in-step.md) explains that role.

## What each component needs

Estimates from the architecture. [Measured memory](../trials/server-memory.md) stays under 1 GB for the API, the worker and the database together, so 4 GB is enough without Neo4j. With it, 8 GB.

| Component | Needs | Size |
| --- | --- | --- |
| Site and admin panel | Static hosting behind a CDN | Small |
| Historical tiles | S3-compatible storage with range requests | About 24 MB with Cliopatria data |
| Relief | S3-compatible storage with range requests | [3.2 GB](../trials/relief.md) up to zoom 8 |
| Media | S3-compatible storage | 1 GB at first, 20 to 100 GB later |
| API | One container | About 200 MB of RAM |
| Worker | One container, used in bursts | About 250 MB of RAM |
| Database | PostgreSQL 18 with PostGIS 3.7, amd64 image | Under 2 GB at first, up to 10 GB |
| Genealogy graph | Neo4j Community, from phase 5 | At least 2 GB of RAM, 2 vCPU and 10 GB of disk |

## Releasing a change

The [Deploy workflow](../../.github/workflows/deploy.yml) does it for every change in `main`, once CI passes:

1. Builds the images and stores them in the registry, tagged with the commit.
2. Prepares the server, copies `deploy/` to it and runs `deploy.sh`.
3. `deploy.sh` runs the migrations, which stay compatible with the previous version, and then replaces the containers.
4. If the new version is not healthy within 3 minutes, `deploy.sh` brings the previous one back and the workflow fails.
5. Publishes the site and the panel, and checks everything from outside.

Replacing the API takes a few seconds, during which only cached answers are available.

`deploy/rehearse.sh` rehearses a deployment, an update and a rollback on every pull request. The server, the tunnel and Cloudflare are left out.

## Security and backups

- The database is not reachable from the internet.
- No web port is open: the server connects out to Cloudflare through a tunnel. SSH only accepts keys.
- Secrets live in GitHub Actions and in a file on the server, never in the repository. Only workflows that run from `main` can read them.
- The SSH key gives full control of the server, so it is used for nothing else.
- Publishing files and writing backups use separate credentials.
- The database is backed up on every deployment and daily at 03:00 UTC, and copies are kept for 7 days, so at most one day of changes is lost.
- The [Monitor workflow](../../.github/workflows/monitor.yml) checks every hour that the site, the panel and the API answer, and that there is a recent backup. If not, GitHub sends an email.
- Restoring a backup is rehearsed before the site goes public, and then every quarter.

The `docker/backup` image does these jobs, and `make test` checks them on every pull request:

| Command | What it does |
| --- | --- |
| `backup.sh` | Dumps the database, uploads it, compares the upload and deletes copies older than 7 days |
| `schedule.sh` | Runs `backup.sh` on starting and then every day, and retries every hour if it fails |
| `restore.sh <new database>` | Restores the latest copy, or the one given, into a new database |
| `rehearse.sh` | Backs up, restores into a temporary database and compares the contents |

A restore never overwrites the live database. To recover, stop the API and the worker, restore into a new database, check it, and point `DATABASE_URL` at it.

## Environments

| Environment | Where | Status |
| --- | --- | --- |
| Local | Containers | See the [guide](../development/local-environment.md) |
| Production | OVHcloud and Cloudflare | Not ordered |
