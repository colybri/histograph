import { fromPostgresYear } from '@histograph/domain';
import { type RawBuilder, sql } from 'kysely';

/** Years are astronomical and both ends are included. */
export interface Period {
  from: number;
  to: number;
}

/** The first and the last year of a `daterange`, as PostgreSQL counts them. */
export const years = (range: RawBuilder<unknown>) => sql`
  extract(year FROM lower(${range}))::int AS "from",
  extract(year FROM upper(${range}) - 1)::int AS "to"
`;
export const toPeriod = <T extends Period>(row: T): T => ({
  ...row,
  from: fromPostgresYear(row.from),
  to: fromPostgresYear(row.to),
});
