import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';

/** The same image as compose.yaml, without any migration. */
export function startPostgis(): Promise<StartedPostgreSqlContainer> {
  return new PostgreSqlContainer('postgis/postgis:18-3.7').withPlatform('linux/amd64').start();
}
