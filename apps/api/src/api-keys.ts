import { createHash, randomBytes } from 'node:crypto';
import type { Database } from '@histograph/db';
import type { Role } from '@histograph/domain';
import type { Viewer } from './auth.ts';
import { badInput, fail } from './errors.ts';
import { isId } from './members.ts';

/** A program that has sent a key which works. */
export interface Program {
  keyId: string;
  canPublish: boolean;
  /** Who created the key. The program can do no more than them. */
  member: Viewer;
}

export interface ApiKey {
  id: string;
  name: string;
  author: string;
  canPublish: boolean;
  expiresAt: Date;
  revoked: boolean;
  lastUsedAt: Date | null;
}

const PREFIX = 'hg_';
const MAX_DAYS = 365;
const DAY_MS = 24 * 60 * 60 * 1000;
/** To know if a key is still in use, it is enough. */
const USE_PRECISION_MS = 60_000;

const hashOf = (secret: string) => createHash('sha256').update(secret).digest('hex');

const selectKeys = (database: Database) =>
  database
    .selectFrom('api_key as k')
    .innerJoin('member as m', 'm.id', 'k.member_id')
    .select((e) => [
      ...(['k.id', 'k.name', 'm.name as author', 'k.can_publish as canPublish'] as const),
      ...(['k.expires_at as expiresAt', 'k.last_used_at as lastUsedAt'] as const),
      e('k.revoked_at', 'is not', null).$castTo<boolean>().as('revoked'),
    ]);

export const listApiKeys = (database: Database): Promise<ApiKey[]> =>
  selectKeys(database).orderBy('k.created_at', 'desc').execute();

const findApiKey = (database: Database, id: string): Promise<ApiKey> =>
  selectKeys(database).where('k.id', '=', id).executeTakeFirstOrThrow();

/** The secret is only known now: the database keeps its hash. */
export async function createApiKey(
  database: Database,
  viewer: Viewer,
  { name, canPublish, days }: { name: string; canPublish: boolean; days: number },
): Promise<{ apiKey: ApiKey; secret: string }> {
  const trimmed = name.trim();
  if (!trimmed || trimmed.length > 100) throw badInput('"name" needs from 1 to 100 characters');
  if (days < 1 || days > MAX_DAYS) throw badInput(`"days" goes from 1 to ${MAX_DAYS}`);
  const secret = PREFIX + randomBytes(32).toString('base64url');
  const { id } = await database
    .insertInto('api_key')
    .values({
      ...{ name: trimmed, hash: hashOf(secret), member_id: viewer.id, can_publish: canPublish },
      expires_at: new Date(Date.now() + days * DAY_MS),
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  return { apiKey: await findApiKey(database, id), secret };
}

/** It stops working at once. What it sent stays. */
export async function revokeApiKey(database: Database, id: string): Promise<ApiKey> {
  const { numUpdatedRows } = isId(id)
    ? await database
        .updateTable('api_key')
        .set((e) => ({ revoked_at: e.fn.coalesce('revoked_at', e.val(new Date())) }))
        .where('id', '=', id)
        .executeTakeFirstOrThrow()
    : { numUpdatedRows: 0n };
  if (!numUpdatedRows) throw badInput('There is no such key');
  return findApiKey(database, id);
}

/** Which program sends this header. Nothing without one, and an error if the key does not work. */
export async function readApiKey(
  database: Database,
  authorization: string | undefined,
): Promise<Program | null> {
  if (!authorization) return null;
  const secret = authorization.match(/^Bearer (hg_[\w-]{43})$/i)?.[1];
  const found =
    secret &&
    (await database
      .selectFrom('api_key as k')
      .innerJoin('member as m', 'm.id', 'k.member_id')
      .select([
        ...(['k.id as keyId', 'k.can_publish', 'k.last_used_at', 'k.expires_at'] as const),
        ...(['m.id', 'm.name', 'm.email', 'm.role'] as const),
      ])
      .where('k.hash', '=', hashOf(secret))
      .where('k.revoked_at', 'is', null)
      .where('m.active', '=', true)
      .executeTakeFirst());
  const now = new Date();
  if (!found || found.expires_at <= now) {
    throw fail('INVALID_KEY', 'This key does not exist, has expired or has been revoked');
  }
  const { keyId, can_publish, last_used_at, id, name, email, role } = found;
  if (!last_used_at || now.getTime() - last_used_at.getTime() > USE_PRECISION_MS) {
    await database
      .updateTable('api_key')
      .set({ last_used_at: now })
      .where('id', '=', keyId)
      .execute();
  }
  return { keyId, canPublish: can_publish, member: { id, name, email, role: role as Role } };
}
