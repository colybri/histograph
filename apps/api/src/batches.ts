import type { Database } from '@histograph/db';
import { hasRole } from '@histograph/domain';
import { GraphQLError } from 'graphql';
import { type RawBuilder, sql } from 'kysely';
import type { Program } from './api-keys.ts';
import type { Viewer } from './auth.ts';
import { type Format, type RowChange, type RowError, readBatchFile } from './batch-file.ts';
import { type Step, stepChange } from './change-steps.ts';
import {
  type Change,
  hasText,
  type ListFilter,
  type Origin,
  type StateChangeInput,
  saveCityChange,
  saveRelationChange,
  saveRouteChange,
  saveStagesChange,
  saveStateChange,
} from './changes.ts';
import { badInput, FORBIDDEN, fail } from './errors.ts';
import { isId } from './members.ts';
import { type StageInput, stagesOf } from './stages.ts';
import { inTransaction } from './transaction.ts';

export interface Batch {
  id: string;
  name: string;
  /**
   * If nobody sent a file, the panel prepared what changes when a region goes to another state, or
   * when several states become one.
   */
  kind: 'file' | 'transfer' | 'merge';
  status: 'waiting' | 'done' | 'failed';
  errors: RowError[];
  memberId: string;
  authorName: string;
  apiKeyId: string | null;
  apiKeyName: string | null;
  createdAt: Date;
  /** How many changes it has in each status. */
  counts: Partial<Record<Change['status'], number>>;
}

/** With more, whoever corrects the file has enough to begin. */
const MAX_ERRORS = 100;

const select = sql`
  SELECT b.id, b.name, 
    CASE WHEN b.format IN ('transfer', 'merge') THEN b.format ELSE 'file' END AS kind, b.status, b.errors, b.member_id AS "memberId", m.name AS "authorName",
    b.api_key_id AS "apiKeyId", k.name AS "apiKeyName", b.created_at AS "createdAt",
    coalesce((
      SELECT jsonb_object_agg(status, total) FROM (
        SELECT status, count(*) AS total FROM change WHERE batch_id = b.id GROUP BY status
      ) AS counted
    ), '{}') AS counts
  FROM change_batch b
  JOIN member m ON m.id = b.member_id
  LEFT JOIN api_key k ON k.id = b.api_key_id
`;

/** The ones with something to review go first, and then the last ones. */
export async function listBatches(
  database: Database,
  first: number,
  skip = 0,
  /** With a status, the ones that have some change in it. */
  { text, status, author }: ListFilter = {},
): Promise<Batch[]> {
  const has = (wanted: RawBuilder<unknown>) =>
    sql<boolean>`EXISTS (SELECT FROM change WHERE batch_id = b.id AND ${wanted})`;
  const { rows } = await sql<Batch>`
    ${select}
    -- Deleting all its drafts is how someone gives up what the panel prepared.
    WHERE (b.format NOT IN ('transfer', 'merge') OR ${has(sql`true`)})
      AND (${!text?.trim()} OR ${hasText(sql`b.name`, text)})
      AND (${status ?? null}::text IS NULL OR ${has(sql`status = ${status ?? null}`)})
      AND (${author ?? null}::uuid IS NULL OR b.member_id = ${author ?? null})
    ORDER BY ${has(sql`status = 'review'`)} DESC, b.created_at DESC, b.id
    LIMIT ${first} OFFSET ${skip}
  `.execute(database);
  return rows;
}

export async function findBatch(database: Database, id: string): Promise<Batch | null> {
  if (!isId(id)) return null;
  const { rows } = await sql<Batch>`${select} WHERE b.id = ${id}`.execute(database);
  return rows[0] ?? null;
}

interface File {
  name: string;
  format: Format;
  content: Buffer;
  /** From a program: sending it again gives back the first one. */
  idempotencyKey: string | null;
}
/** Keeps the file until `readBatches` gets to it. */
export async function receiveBatch(
  database: Database,
  member: Viewer,
  program: Program | null,
  { name, format, content, idempotencyKey }: File,
): Promise<string> {
  const sent = (program && idempotencyKey?.trim()) || null;
  if (sent && sent.length > 200) throw badInput('"Idempotency-Key" is too long');
  const created = await database
    .insertInto('change_batch')
    .values({
      ...{ format, content, member_id: member.id, name: name.trim().slice(0, 200) || format },
      ...{ api_key_id: program?.keyId ?? null, idempotency_key: sent },
    })
    .onConflict((conflict) => conflict.constraint('change_batch_sent_once').doNothing())
    .returning('id')
    .executeTakeFirst();
  if (created) return created.id;
  const { id } = await database
    .selectFrom('change_batch')
    .select('id')
    .where('api_key_id', '=', program?.keyId ?? null)
    .where('idempotency_key', '=', sent)
    .executeTakeFirstOrThrow();
  return id;
}

/** An empty one, for the drafts that the panel prepares together. */
export async function openBatch(
  database: Database,
  viewer: Viewer,
  format: 'transfer' | 'merge',
  name: string,
): Promise<{ id: string; origin: () => Origin }> {
  const { id } = await database
    .insertInto('change_batch')
    .values({
      ...{ name, format, status: 'done', content: null, member_id: viewer.id },
      ...{ api_key_id: null, idempotency_key: null },
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  let row = 0;
  return { id, origin: () => ({ apiKeyId: null, batch: { id, row: ++row } }) };
}

/** Reads the files that wait, one by one. If the API stops half way, the next one starts again. */
export async function readBatches(database: Database): Promise<void> {
  while (await readNext(database));
}

const readNext = (database: Database): Promise<boolean> =>
  database.transaction().execute(async (transaction) => {
    const waiting = await transaction
      .selectFrom('change_batch as b')
      .innerJoin('member as m', 'm.id', 'b.member_id')
      .leftJoin('api_key as k', 'k.id', 'b.api_key_id')
      .select([
        ...(['b.id', 'b.format', 'b.content', 'b.api_key_id', 'k.can_publish'] as const),
        ...(['m.id as memberId', 'm.name', 'm.email', 'm.role'] as const),
      ])
      .where('b.status', '=', 'waiting')
      .orderBy('b.created_at')
      .limit(1)
      .forUpdate('b')
      .skipLocked()
      .executeTakeFirst();
    if (!waiting?.content || waiting.format === 'transfer' || waiting.format === 'merge')
      return false;
    const { id, format, content, api_key_id, can_publish, memberId, name, email } = waiting;
    const member: Viewer = { id: memberId, name, email, role: waiting.role };

    await sql`SAVEPOINT changes`.execute(transaction);
    let errors: RowError[];
    try {
      const file = readBatchFile(format, content);
      errors = file.errors;
      const steps: Step[] = !api_key_id ? [] : can_publish ? ['submit', 'publish'] : ['submit'];
      const context = { transaction, member, steps, apiKeyId: api_key_id, batch: id };
      const added = new Map<string, string>();
      const named = new Map<string, string>();
      const staged = new Map<string, Staged>();
      // The routes can belong to the states that come after them.
      const isRoute = ({ kind }: RowChange) => kind === 'route';
      const ordered = [
        ...file.changes.filter((change) => !isRoute(change)),
        ...file.changes.filter(isRoute),
      ];
      for (const change of ordered) {
        if (errors.length >= MAX_ERRORS) break;
        const error = await saveRow(context, change.row, async (origin) => {
          if (change.kind === 'route') {
            const states = change.input.states.map(({ slug, ...state }) => ({
              ...{ ...state, slug: slug ? (named.get(slug) ?? slug) : null },
            }));
            return saveRouteChange(transaction, member, null, { ...change.input, states }, origin);
          }
          if (change.kind !== 'state') return saveInput(transaction, member, change, origin);
          const input = withAdded(change.input, added);
          const saved = await saveStateChange(transaction, member, null, input, origin);
          const slug = input.slug ?? saved.id;
          if (input.newState) {
            added.set(keyOf(input.newState), saved.id);
            if (!input.newState.isRegion) named.set(input.newState.name.trim(), saved.id);
          }
          if (change.stage) {
            const { row } = change;
            const { source } = input;
            const before = staged.get(slug) ?? { row, source, stages: [] };
            staged.set(slug, { ...before, stages: [...before.stages, change.stage] });
          }
          return saved;
        });
        if (error) errors.push(error);
      }
      // The stages of a state go together, after all its borders.
      for (const [slug, { row, source, stages }] of errors.length ? [] : staged) {
        const error = await saveRow(context, row, async (origin) => {
          const all = [...(await currentStages(transaction, slug)), ...stages];
          const input = { slug, source, stages: all };
          return saveStagesChange(transaction, member, null, input, origin);
        });
        if (error) errors.push(error);
      }
    } catch (error) {
      console.error(`The batch ${id} cannot be read`, error);
      const message = 'It failed. Nothing is saved';
      errors = [{ row: null, column: null, problem: 'invalid', message }];
    }
    if (errors.length) await sql`ROLLBACK TO SAVEPOINT changes`.execute(transaction);
    errors.sort((one, other) => (one.row ?? 0) - (other.row ?? 0));
    await transaction
      .updateTable('change_batch')
      .set({
        status: errors.length ? 'failed' : 'done',
        errors: JSON.stringify(errors.slice(0, MAX_ERRORS)),
        content: null,
      })
      .where('id', '=', id)
      .execute();
    return true;
  });

interface Staged {
  /** The first one that has a stage. */
  row: number;
  source: StateChangeInput['source'];
  stages: StageInput[];
}

/** The rows with the same new names are about the same state. */
const keyOf = ({ name, englishName, wikidataId, isRegion }: NewState) =>
  JSON.stringify([name, englishName, wikidataId ?? null, Boolean(isRegion)]);
type NewState = NonNullable<StateChangeInput['newState']>;

function withAdded(input: StateChangeInput, added: Map<string, string>): StateChangeInput {
  const id = input.newState && added.get(keyOf(input.newState));
  return id ? { ...input, slug: id, newState: null } : input;
}

/** The ones that a state already has. Nothing for a new one. */
async function currentStages(database: Database, slug: string): Promise<StageInput[]> {
  const state = await database
    .selectFrom('entity')
    .select('id')
    .where('slug', '=', slug)
    .executeTakeFirst();
  return state ? stagesOf(database, [state.id]) : [];
}

interface Context {
  transaction: Database;
  member: Viewer;
  /** How far its changes go: what a person sends stays as drafts, to look at it again. */
  steps: Step[];
  apiKeyId: string | null;
  batch: string;
}
async function saveRow(
  { transaction, member, steps, apiKeyId, batch }: Context,
  row: number,
  save: (origin: Origin) => Promise<Change>,
): Promise<RowError | null> {
  await sql`SAVEPOINT row`.execute(transaction);
  try {
    const { id } = await save({ apiKeyId, batch: { id: batch, row } });
    for (const step of steps) await stepChange(transaction, member, id, step, '');
    await sql`RELEASE SAVEPOINT row`.execute(transaction);
    return null;
  } catch (error) {
    if (!(error instanceof GraphQLError)) throw error;
    await sql`ROLLBACK TO SAVEPOINT row`.execute(transaction);
    const { column = null, problem = 'invalid' } = error.extensions as Partial<RowError>;
    return { row, column, problem, message: error.message };
  }
}

function saveInput(
  transaction: Database,
  member: Viewer,
  { kind, input }: Exclude<RowChange, { kind: 'state' | 'route' }>,
  origin: Origin,
): Promise<Change> {
  switch (kind) {
    case 'city':
      return saveCityChange(transaction, member, null, input, origin);
    case 'relation':
      return saveRelationChange(transaction, member, null, input, origin);
  }
}

/** The steps that make sense for a whole file, and the changes that each one moves. */
const BATCH_STEPS = {
  submit: 'draft',
  publish: 'review',
  reject: 'review',
  undo: 'published',
} as const;
export type BatchStep = keyof typeof BATCH_STEPS;

export function batchStepsOf(viewer: Viewer | null, { counts, memberId }: Batch): BatchStep[] {
  if (!viewer) return [];
  const admin = hasRole(viewer.role, 'admin');
  const author = hasRole(viewer.role, 'editor') && viewer.id === memberId;
  return (Object.keys(BATCH_STEPS) as BatchStep[]).filter(
    (step) => counts[BATCH_STEPS[step]] && (admin || (author && step === 'submit')),
  );
}

/** Moves together all its changes that can take the step. If one fails, none moves. */
export async function stepBatch(
  database: Database,
  viewer: Viewer,
  id: string,
  step: BatchStep,
  note: string,
): Promise<Batch> {
  const batch = await findBatch(database, id);
  if (!batch) throw badInput('There is no such batch');
  if (!batchStepsOf(viewer, batch).includes(step)) {
    throw fail(FORBIDDEN, `You cannot ${step} this batch now`);
  }
  return inTransaction(database, async (transaction) => {
    const changes = await transaction
      .selectFrom('change')
      .select('id')
      .where('batch_id', '=', id)
      .where('status', '=', BATCH_STEPS[step])
      // A route can belong to the states that come with it.
      .orderBy(sql`EXISTS (SELECT FROM change_route WHERE change_id = change.id)`)
      .orderBy('batch_row')
      // What adds a state goes before its stages.
      .orderBy(sql`entity_id IS NOT NULL`)
      .execute();
    // What others need goes the first one to the map, and leaves it the last one.
    if (step === 'undo') changes.reverse();
    for (const change of changes) {
      await stepChange(transaction, viewer, change.id, step satisfies Step, note);
    }
    return (await findBatch(transaction, id)) ?? batch;
  });
}
