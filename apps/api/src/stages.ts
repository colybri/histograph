import type { Database } from '@histograph/db';
import { type RawBuilder, sql } from 'kysely';
import type { Citation } from './citation.ts';
import { badInput } from './errors.ts';
import { type Period, toPeriod, years } from './period.ts';

/** A name with its years in the history of a state, such as the Republic in the one of Rome. */
export interface Stage extends Period {
  /** In Spanish. */
  name: string;
  englishName: string;
  /** The position in the list of the one that it is inside of. */
  parent: number | null;
  /** What happened in it, in Spanish. */
  description: string | null;
  /** Nothing while it is only in a change. */
  citation: Citation | null;
}
export interface StageInput extends Period {
  name: string;
  englishName: string;
  parent?: number | null | undefined;
  description?: string | null | undefined;
}

const MAX_STAGES = 100;
/** Of the description of an entity or of a stage, in characters. */
export const MAX_DESCRIPTION = 4000;

/** Checks that they fit: each one inside its own, and without sharing years at the same level. */
export function readStages(input: readonly StageInput[]) {
  if (input.length > MAX_STAGES) throw badInput(`A state has at most ${MAX_STAGES} stages`);
  const stages = input.map(({ name, englishName, parent, from, to, description }) => ({
    ...{ name: name.trim(), englishName: englishName.trim(), parent: parent ?? null, from, to },
    description: description?.trim() || null,
  }));
  const wrong = (name: string, why: string) => badInput(`The stage "${name}" ${why}`);
  stages.forEach((stage, i) => {
    const { name, englishName, parent, from, to, description } = stage;
    if (!name || !englishName || name.length > 200 || englishName.length > 200) {
      throw wrong(name, 'needs both names, of at most 200 characters');
    }
    if ((description?.length ?? 0) > MAX_DESCRIPTION) {
      throw wrong(name, `has a description of more than ${MAX_DESCRIPTION} characters`);
    }
    if (to < from) throw wrong(name, 'ends before it starts');
    if (parent !== null) {
      const outer = stages[parent];
      if (!outer) throw wrong(name, 'is inside one that is not in the list');
      if (from < outer.from || to > outer.to) throw wrong(name, `goes out of "${outer.name}"`);
      // Each step goes to an outer one, so with more steps than stages it goes round.
      let steps = 0;
      for (let at: number | null = parent; at !== null; at = stages[at]?.parent ?? null) {
        if (++steps > stages.length) throw wrong(name, 'is inside itself');
      }
    }
    const other = stages
      .slice(0, i)
      .find((one) => one.parent === parent && one.from <= to && one.to >= from);
    if (other) throw wrong(name, `shares years with "${other.name}"`);
  });
  return stages;
}

type Row = Omit<Stage, 'citation'> & { key: string } & {
  [K in keyof Citation]: Citation[K] | null;
};

/** The ones of several states, in the order in which they were written. */
export const stagesOf = (database: Database, states: readonly string[]) =>
  read(
    database,
    sql`v.entity_id AS key, src.title, src.url, src.license, src.attribution, s.locator`,
    sql`stage_version v JOIN stage s ON s.version_id = v.id JOIN source src ON src.id = s.source_id
      WHERE v.current AND v.entity_id = ANY(${states}::uuid[])`,
  );
export const stagesOfChange = (database: Database, change: string) =>
  read(database, sql`change_id AS key`, sql`change_stage s WHERE change_id = ${change}`);

async function read(
  database: Database,
  more: RawBuilder<unknown>,
  from: RawBuilder<unknown>,
): Promise<(Stage & { key: string })[]> {
  const { rows } = await sql<Row>`
    SELECT ${more}, name_es AS name, name_en AS "englishName", parent, s.description, ${years(sql`s.valid`)}
    FROM ${from} ORDER BY position
  `.execute(database);
  return rows.map(({ title, url, license, attribution, locator, ...stage }) => ({
    ...toPeriod(stage),
    citation: title
      ? {
          ...{ title, url: url ?? '', license: license ?? '' },
          ...{ attribution: attribution ?? '', locator: locator ?? '' },
        }
      : null,
  }));
}
