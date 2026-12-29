import type { Database, RouteKind } from '@histograph/db';
import { sql } from 'kysely';
import { badInput, fail } from './errors.ts';
import { read, toCode } from './relation-types.ts';

/** What a route can be inside its class, such as a pilgrimage. */
export interface RouteSubtype {
  code: string;
  kind: RouteKind;
  /** In Spanish. */
  name: string;
  /** Whether a member added it. */
  custom: boolean;
}

export const listRouteSubtypes = (database: Database): Promise<RouteSubtype[]> =>
  database
    .selectFrom('route_subtype')
    .selectAll()
    .orderBy('kind')
    .orderBy('custom')
    .orderBy('name')
    .execute();

export async function addRouteSubtype(
  database: Database,
  kind: RouteKind,
  written: string,
): Promise<RouteSubtype> {
  if (kind === 'river') throw badInput('A river has no subtypes');
  const name = read('name', written);
  if (!toCode(name)) throw badInput('"name" cannot be this one');
  if (await lookUp(database, kind, name)) {
    throw fail('SUBTYPE_EXISTS', `There is already a subtype "${name}"`);
  }
  // Two classes can have one with the same name.
  const added = await database
    .insertInto('route_subtype')
    .values({ code: `${kind}_${toCode(name)}`, kind, name, custom: true })
    .onConflict((conflict) => conflict.doNothing())
    .returningAll()
    .executeTakeFirst();
  if (!added) throw fail('SUBTYPE_EXISTS', `There is already a subtype "${name}"`);
  return added;
}

/** Only one that nobody has used: the history keeps the others. */
export async function deleteRouteSubtype(database: Database, code: string): Promise<string> {
  const used = await database
    .selectFrom('change_route')
    .select('change_id')
    .where('subtype', '=', code)
    .limit(1)
    .executeTakeFirst();
  if (used) throw fail('SUBTYPE_IN_USE', 'There are changes with this subtype');
  const { numDeletedRows } = await database
    .deleteFrom('route_subtype')
    .where('code', '=', code)
    .where('custom', '=', true)
    .executeTakeFirst();
  if (!numDeletedRows) {
    throw badInput('There is no such subtype, or it is not one that members added');
  }
  return code;
}

/** Its code, from it or from its name. Null without any. */
export async function findSubtype(
  database: Database,
  kind: RouteKind,
  written: string | null | undefined,
): Promise<string | null> {
  const wanted = written?.trim();
  if (!wanted) return null;
  const found = await lookUp(database, kind, wanted);
  if (!found) {
    throw badInput(`There is no subtype "${wanted}" of "${kind}"`, {
      ...{ column: 'subtype', problem: 'not_an_option' },
    });
  }
  return found.code;
}

/** In any case and without accents, as people write it in a file. */
const lookUp = (database: Database, kind: RouteKind, wanted: string) =>
  database
    .selectFrom('route_subtype')
    .select('code')
    .where('kind', '=', kind)
    .where((is) =>
      is.or([
        is('code', '=', wanted),
        sql<boolean>`lower(unaccent(name)) = lower(unaccent(${wanted}::text))`,
      ]),
    )
    .executeTakeFirst();
