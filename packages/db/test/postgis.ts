import { fileURLToPath } from 'node:url';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';

const extensions = fileURLToPath(new URL('../../../docker/db/20-extensions.sql', import.meta.url));

/** The same image and start-up script as compose.yaml. */
export function startPostgis(): Promise<StartedPostgreSqlContainer> {
  return new PostgreSqlContainer('postgis/postgis:18-3.7')
    .withPlatform('linux/amd64')
    .withCopyFilesToContainer([
      { source: extensions, target: '/docker-entrypoint-initdb.d/20-extensions.sql' },
    ])
    .start();
}
