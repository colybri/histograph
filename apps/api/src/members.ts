import type { Database } from '@histograph/db';
import { hasRole, type Role } from '@histograph/domain';
import type { Kysely, Selectable } from 'kysely';
import type { Viewer } from './auth.ts';
import { badInput, FORBIDDEN, fail } from './errors.ts';

type Tables = Database extends Kysely<infer Schema> ? Schema : never;
export type Member = Pick<
  Selectable<Tables['member']>,
  'id' | 'name' | 'email' | 'role' | 'active'
>;
const columns = ['id', 'name', 'email', 'role', 'active'] as const;

/** Stops whoever has not signed in, or has a role with fewer permissions. */
export function requireRole(viewer: Viewer | null, needed: Role): Viewer {
  if (viewer && hasRole(viewer.role, needed)) return viewer;
  throw fail(FORBIDDEN, `Only a member with the role "${needed}" can do this`);
}

export const listMembers = (database: Database): Promise<Member[]> =>
  database.selectFrom('member').select(columns).orderBy('name').orderBy('email').execute();

export const isId = (text: string): boolean =>
  /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(text);

export async function findMember(database: Database, id: string): Promise<Member> {
  const member = isId(id)
    ? await database.selectFrom('member').select(columns).where('id', '=', id).executeTakeFirst()
    : undefined;
  if (!member) throw badInput('There is no such member');
  return member;
}

export async function addMember(
  database: Database,
  { name, email, role }: Pick<Member, 'name' | 'email' | 'role'>,
): Promise<Member> {
  const values = { name: name.trim(), email: email.trim().toLowerCase(), role };
  if (!values.name || values.name.length > 100) {
    throw badInput('"name" needs from 1 to 100 characters');
  }
  if (values.email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email)) {
    throw badInput('"email" is not an email address');
  }
  const member = await database
    .insertInto('member')
    .values(values)
    .onConflict((conflict) => conflict.column('email').doNothing())
    .returning(columns)
    .executeTakeFirst();
  if (!member) throw fail('ALREADY_EXISTS', 'There is already a member with that email');
  return member;
}

/** Changes the role of a member, or closes their access. There is always an administrator left. */
export async function changeMember(
  database: Database,
  id: string,
  change: { role?: Role; active?: boolean },
): Promise<Member> {
  await findMember(database, id);
  return database.transaction().execute(async (transaction) => {
    // Two administrators could otherwise remove each other at the same time.
    const admins = await transaction
      .selectFrom('member')
      .select('id')
      .where('role', '=', 'admin')
      .where('active', '=', true)
      .orderBy('id')
      .forUpdate()
      .execute();
    const leaves = change.active === false || (change.role && change.role !== 'admin');
    if (leaves && admins.length === 1 && admins[0]?.id === id) {
      throw fail('LAST_ADMIN', 'The last administrator cannot leave');
    }
    if (change.active === false) {
      await transaction.deleteFrom('member_session').where('member_id', '=', id).execute();
      await transaction.deleteFrom('member_link').where('value', '=', id).execute();
    }
    return transaction
      .updateTable('member')
      .set({ ...change, updated_at: new Date() })
      .where('id', '=', id)
      .returning(columns)
      .executeTakeFirstOrThrow();
  });
}
