import type { Database } from '@histograph/db';
import { sql } from 'kysely';
import type { Viewer } from './auth.ts';
import { type Batch, findBatch, openBatch } from './batches.ts';
import {
  type CommonInput,
  findId,
  saveMergeChange,
  saveNameChange,
  saveStagesChange,
} from './changes.ts';
import { badInput } from './errors.ts';
import { type Period, toPeriod, years } from './period.ts';
import { type Stage, type StageInput, stagesOf } from './stages.ts';
import { inTransaction } from './transaction.ts';

export interface StateMergeInput extends Pick<CommonInput, 'source' | 'note'> {
  state: string;
  others: string[];
}

const MAX_OTHERS = 50;

/**
 * Prepares that several states become one: a merge for each of the others, and the stages of the
 * one that stays, with one for each of them. They are drafts, so whoever asked can correct them.
 */
export async function mergeStates(
  database: Database,
  viewer: Viewer,
  { state, others, source, note }: StateMergeInput,
  /** What the whole is called, if its last name is not enough. */
  general?: { name: string; englishName: string },
): Promise<Batch> {
  const slugs = [...new Set(others)];
  if (!slugs.length || slugs.length > MAX_OTHERS) {
    throw badInput(`A state can take from 1 to ${MAX_OTHERS} others at once`);
  }
  return inTransaction(database, async (transaction) => {
    const id = await findId(transaction, state, 'polity', 'state');
    const ids: string[] = [];
    for (const slug of slugs) ids.push(await findId(transaction, slug, 'polity', 'others'));
    if (ids.includes(id)) throw badInput('A state cannot take itself');

    const all = [id, ...ids];
    const names = await namesOf(transaction, all);
    const drawn = await piecesOf(transaction, all);
    const missing = slugs.find((_slug, i) => !drawn.some(({ state }) => state === ids[i]));
    if (missing) throw badInput(`"${missing}" has no borders on the map`);
    const stages = Map.groupBy(await stagesOf(transaction, all), ({ key }) => key);

    const taken = ids.map((one) => names.get(one)?.name).join(', ');
    const batch = await openBatch(
      transaction,
      viewer,
      'merge',
      `${taken} → ${names.get(id)?.name}`.slice(0, 200),
    );
    const next = mergeStages(id, drawn, names, stages);
    for (const slug of slugs) {
      const merge = { slug, into: state, source, note };
      await saveMergeChange(transaction, viewer, null, merge, batch.origin());
    }
    if (next.length) {
      const change = { slug: state, stages: next, source, note };
      await saveStagesChange(transaction, viewer, null, change, batch.origin());
    }
    if (general) {
      // Its years are the ones of the state, and not these.
      const change = { slug: state, ...general, isGeneral: true, from: 1, to: 1, source, note };
      await saveNameChange(transaction, viewer, null, change, batch.origin());
    }
    const saved = await findBatch(transaction, batch.id);
    if (!saved) throw new Error(`The batch ${batch.id} has disappeared`);
    return saved;
  });
}

interface Name {
  name: string;
  englishName: string;
}
async function namesOf(database: Database, ids: string[]): Promise<Map<string, Name>> {
  const { rows } = await sql<Name & { id: string }>`
    SELECT id, coalesce(es, en, slug) AS name, coalesce(en, es, slug) AS "englishName"
    FROM entity e, LATERAL (SELECT name_of(id, 'es') AS es, name_of(id, 'en') AS en) AS named
    WHERE id = ANY(${ids}::uuid[])
  `.execute(database);
  return new Map(rows.map(({ id, ...name }) => [id, name]));
}

/** Some years in which a state gives its borders to the one that stays. */
interface Piece extends Period {
  state: string;
}

/**
 * The years with borders of each state, without the ones that an earlier one of the list has, as
 * the merges leave them. One that only has years of the others keeps a piece without any, so that
 * it is not taken for one that is not drawn.
 */
async function piecesOf(database: Database, ids: string[]): Promise<Piece[]> {
  const { rows } = await sql<Piece & { from: number | null }>`
    WITH life AS (
      SELECT entity_id AS state, array_position(${ids}::uuid[], entity_id) AS place,
        range_agg(valid) AS years
      FROM map_territory WHERE entity_id = ANY(${ids}::uuid[]) GROUP BY entity_id
    ), own AS (
      SELECT state, place, years - coalesce((
        SELECT range_agg(period) FROM life before, LATERAL unnest(before.years) AS period
        WHERE before.place < life.place
      ), '{}') AS years
      FROM life
    )
    SELECT state, ${years(sql`period`)} FROM own LEFT JOIN LATERAL unnest(years) AS period ON true
    ORDER BY period, place
  `.execute(database);
  return rows.map((row) => (row.from === null ? { ...row, from: 1, to: 0 } : toPeriod(row)));
}

/**
 * One stage for each state, with the ones that it had inside. A gap between two pieces of the same
 * state does not divide it, unless another one was there. If the one that stays had stages, they
 * stay as they are, because they already say what its own years were.
 */
export function mergeStages(
  state: string,
  drawn: readonly Piece[],
  names: ReadonlyMap<string, Name>,
  stages: ReadonlyMap<string, readonly Stage[]>,
): StageInput[] {
  const own = stages.get(state) ?? [];
  const fixed = own.filter(({ parent }) => parent === null);
  const pieces = [
    ...(own.length ? fixed.map(({ from, to }) => ({ state, from, to })) : []),
    ...drawn
      .filter((piece) => piece.from <= piece.to && !(own.length && piece.state === state))
      .flatMap((piece) => without(piece, piece.state === state ? [] : fixed)),
  ].sort((one, other) => one.from - other.from);

  // Two that were called the same are one stage, unless they had some inside.
  const sameName = (one: Piece, other: Piece) =>
    names.get(one.state)?.name === names.get(other.state)?.name &&
    !stages.get(one.state)?.length &&
    !stages.get(other.state)?.length;
  const joined: Piece[] = [];
  for (const piece of pieces) {
    const last = joined.at(-1);
    if (last && (last.state === piece.state || sameName(last, piece))) last.to = piece.to;
    else joined.push({ ...piece });
  }
  if (joined.length < 2 && !own.length) return [];
  if (joined.every((piece) => piece.state === state)) return [];

  const next: StageInput[] = own.map(({ name, englishName, parent, from, to, description }) => ({
    ...{ name, englishName, parent, from, to, description },
  }));
  for (const { state: which, from, to } of joined) {
    if (which === state && own.length) continue;
    const name = names.get(which);
    if (!name) continue;
    const outer = next.push({ ...name, parent: null, from, to }) - 1;
    const inside = which === state ? [] : (stages.get(which) ?? []);
    const position = new Map<number, number>();
    // The outer ones first, because each one needs the position of its own.
    for (const [i, stage] of [...inside.entries()].sort(
      ([, a], [, b]) => depth(inside, a) - depth(inside, b),
    )) {
      const parent = stage.parent === null ? outer : position.get(stage.parent);
      if (parent === undefined || stage.from < from || stage.to > to) continue;
      const { name, englishName, description } = stage;
      position.set(
        i,
        next.push({ name, englishName, parent, description, from: stage.from, to: stage.to }) - 1,
      );
    }
  }
  return next;
}

function depth(stages: readonly Stage[], stage: Stage): number {
  const outer = stage.parent === null ? undefined : stages[stage.parent];
  return outer ? depth(stages, outer) + 1 : 0;
}

/** What is left of a piece out of some periods. */
function without(piece: Piece, periods: readonly Period[]): Piece[] {
  return periods.reduce<Piece[]>(
    (left, { from, to }) =>
      left.flatMap((one) =>
        [
          { ...one, to: Math.min(one.to, from - 1) },
          { ...one, from: Math.max(one.from, to + 1) },
        ].filter((rest) => rest.from <= rest.to),
      ),
    [piece],
  );
}
