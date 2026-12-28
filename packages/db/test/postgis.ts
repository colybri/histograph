import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';

/**
 * The same image as compose.yaml, without any migration. Without statistics of its tables, the
 * database expects a lot from them and compiles each query, which took ten times longer than the
 * query itself.
 */
export function startPostgis(): Promise<StartedPostgreSqlContainer> {
  return new PostgreSqlContainer('postgis/postgis:18-3.7')
    .withPlatform('linux/amd64')
    .withCommand(['postgres', '-c', 'jit=off'])
    .start();
}
