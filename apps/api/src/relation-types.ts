import type { Database } from '@histograph/db';
import type { Entity } from './entities.ts';
import { badInput, fail } from './errors.ts';

export interface RelationKind {
  code: string;
  subject_kind: string;
  object_kind: string;
  name: string;
  inverse: string;
  both_ways: boolean;
  custom: boolean;
  /** Whether a region can also be its subject, instead of a state. */
  regions: boolean;
  /** Whether a site can also be its subject, instead of a city. */
  sites: boolean;
}

export const listRelationTypes = (database: Database): Promise<RelationKind[]> =>
  database.selectFrom('relation_type').selectAll().orderBy('custom').orderBy('name').execute();

interface NewRelationType {
  name: string;
  /** Nothing if it is the same from both sides. */
  inverse?: string | null | undefined;
  subject: Entity['kind'];
  object: Entity['kind'];
}
export async function addRelationType(
  database: Database,
  { subject, object, ...names }: NewRelationType,
): Promise<RelationKind> {
  const name = read('name', names.name);
  const symmetric = !names.inverse?.trim();
  const inverse = symmetric ? name : read('inverse', names.inverse ?? '');
  if (symmetric && subject !== object) {
    throw badInput('A relation between two kinds needs "inverse"');
  }
  // "other" is what the old field of the API says for the types that it does not know.
  const code = toCode(name);
  if (!code || code === 'other') throw badInput('"name" cannot be this one');
  const added = await database
    .insertInto('relation_type')
    .values({
      ...{ code, name, inverse, both_ways: symmetric, custom: true },
      ...{ subject_kind: subject, object_kind: object },
    })
    .onConflict((conflict) => conflict.column('code').doNothing())
    .returningAll()
    .executeTakeFirst();
  if (!added) throw fail('TYPE_EXISTS', `There is already a type "${code}"`);
  return added;
}

/** Only one that nobody has used: the history keeps the others. */
export async function deleteRelationType(database: Database, code: string): Promise<string> {
  const used = await database
    .selectFrom('change_relation')
    .select('change_id')
    .where('type', '=', code)
    .limit(1)
    .executeTakeFirst();
  if (used) throw fail('TYPE_IN_USE', 'There are changes with this type');
  const { numDeletedRows } = await database
    .deleteFrom('relation_type')
    .where('code', '=', code)
    .where('custom', '=', true)
    .executeTakeFirst();
  if (!numDeletedRows) throw badInput('There is no such type, or it is not one that members added');
  return code;
}

export function read(field: string, value: string): string {
  const text = value.trim().replace(/\s+/g, ' ');
  if (!text || text.length > 60) throw badInput(`"${field}" needs from 1 to 60 characters`);
  return text;
}

/** "Comerció con" is "comercio_con". */
export const toCode = (name: string) =>
  name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
