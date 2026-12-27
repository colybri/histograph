import type { Database } from '@histograph/db';
import { hasRole } from '@histograph/domain';
import type { Program } from './api-keys.ts';
import { stepChange } from './change-steps.ts';
import { type Change, findChange, type Origin } from './changes.ts';
import { badInput, FORBIDDEN, fail } from './errors.ts';

/** Stops whoever does not send a key, or one whose member can no longer do this. */
export function requireProgram(program: Program | null): Program {
  if (!program) throw fail(FORBIDDEN, 'Send a key in the header "Authorization: Bearer hg_…"');
  if (!hasRole(program.member.role, program.canPublish ? 'admin' : 'editor')) {
    throw fail(FORBIDDEN, 'Whoever created this key no longer has the role that it needs');
  }
  return program;
}

/**
 * Saves what a program sends and takes it as far as its key allows: to review, or to the map.
 * With an idempotency key, sending it again gives back the change of the first time.
 */
export async function propose(
  database: Database,
  { keyId, canPublish, member }: Program,
  idempotencyKey: string | null | undefined,
  save: (database: Database, origin: Origin) => Promise<Change>,
): Promise<Change> {
  const sent = idempotencyKey?.trim() || null;
  if (sent && sent.length > 200) throw badInput('"idempotencyKey" is too long');
  const before = sent && (await findSent(database, keyId, sent));
  if (before) return before;
  try {
    return await database.transaction().execute(async (transaction) => {
      const { id } = await save(transaction, { apiKeyId: keyId, idempotencyKey: sent });
      const change = await stepChange(transaction, member, id, 'submit', '');
      return canPublish ? stepChange(transaction, member, id, 'publish', '') : change;
    });
  } catch (error) {
    // The same one, sent twice at once.
    if (sent && (error as { constraint?: string }).constraint === 'change_sent_once') {
      const twin = await findSent(database, keyId, sent);
      if (twin) return twin;
    }
    throw error;
  }
}

async function findSent(
  database: Database,
  keyId: string,
  idempotencyKey: string,
): Promise<Change | null> {
  const row = await database
    .selectFrom('change')
    .select('id')
    .where('api_key_id', '=', keyId)
    .where('idempotency_key', '=', idempotencyKey)
    .executeTakeFirst();
  return row ? findChange(database, row.id) : null;
}
