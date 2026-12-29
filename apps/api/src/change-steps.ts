import type { Database } from '@histograph/db';
import { hasRole } from '@histograph/domain';
import { type RawBuilder, sql } from 'kysely';
import type { Viewer } from './auth.ts';
import { type Change, findChange } from './changes.ts';
import { badInput, FORBIDDEN, fail } from './errors.ts';
import { inTransaction } from './transaction.ts';

export type Step = 'submit' | 'reopen' | 'reject' | 'publish' | 'undo';

export interface ChangeEvent {
  step: Step;
  author: string;
  note: string;
  at: Date;
}

const AFTER: Record<Step, Change['status']> = {
  submit: 'review',
  reopen: 'draft',
  reject: 'rejected',
  publish: 'published',
  undo: 'undone',
};

/** What someone can do now with a change. Only administrators decide what the map shows. */
export function stepsOf(viewer: Viewer | null, change: Change): Step[] {
  if (!viewer) return [];
  const admin = hasRole(viewer.role, 'admin');
  const responsible = admin || (hasRole(viewer.role, 'editor') && viewer.id === change.authorId);
  switch (change.status) {
    case 'draft':
      return responsible ? ['submit'] : [];
    case 'review':
      return [
        ...(admin ? (['publish', 'reject'] as const) : []),
        ...(responsible ? (['reopen'] as const) : []),
      ];
    case 'published':
      return admin ? ['undo'] : [];
    default:
      // While it is still on the map, it cannot change.
      return responsible && !change.applied ? ['reopen'] : [];
  }
}

export async function stepChange(
  database: Database,
  viewer: Viewer,
  id: string,
  step: Step,
  note: string,
): Promise<Change> {
  const change = await findChange(database, id);
  if (!change) throw badInput('There is no such change');
  if (!stepsOf(viewer, change).includes(step)) {
    throw fail(FORBIDDEN, `You cannot ${step} this change now`);
  }
  if (note.length > 2000) throw badInput('"note" is too long');
  if (step === 'reject' && !note.trim()) throw badInput('Say why it is rejected');
  if (step === 'publish') await requireEntities(database, id);
  if (step === 'undo') await requireUnused(database, id);

  await inTransaction(database, async (transaction) => {
    const { numUpdatedRows } = await transaction
      .updateTable('change')
      .set({
        status: AFTER[step],
        updated_at: new Date(),
        ...(step === 'publish' && { published_at: sql<Date>`clock_timestamp()`, problem: null }),
      })
      .where('id', '=', id)
      // Someone else could have moved it meanwhile.
      .where('status', '=', change.status)
      .executeTakeFirstOrThrow();
    if (!numUpdatedRows) throw fail(FORBIDDEN, 'Someone else has just moved this change');
    await transaction
      .insertInto('change_event')
      .values({ change_id: id, member_id: viewer.id, step, note: note.trim() })
      .execute();
  });
  const moved = await findChange(database, id);
  if (!moved) throw new Error(`The change ${id} has disappeared`);
  return moved;
}

export async function historyOf(database: Database, id: string): Promise<ChangeEvent[]> {
  return database
    .selectFrom('change_event as e')
    .innerJoin('member as m', 'm.id', 'e.member_id')
    .select(['e.step', 'm.name as author', 'e.note', 'e.created_at as at'])
    .where('e.change_id', '=', id)
    .orderBy('e.id')
    .execute();
}

/** A published merge that takes one of these off the map, even if the map does not know it yet. */
const mergeOf = (entities: RawBuilder<unknown>) => sql`
  SELECT FROM change_merge merge JOIN change merging ON merging.id = merge.change_id
  WHERE merging.status = 'published' AND merging.id <> c.id AND merging.entity_id IN (${entities})
`;

/** Undoing the change that added them can have removed them since the draft was saved. */
async function requireEntities(database: Database, id: string): Promise<void> {
  const { rows } = await sql`
    SELECT FROM change c LEFT JOIN change_relation r ON r.change_id = c.id
    LEFT JOIN change_merge m ON m.change_id = c.id
    LEFT JOIN change_place_name p ON p.change_id = c.id
    WHERE c.id = ${id}
      AND (entity_id IS NULL OR EXISTS (SELECT FROM entity WHERE id = entity_id)
        -- The one that adds it goes first, although the map may not have it yet.
        OR EXISTS (
          SELECT FROM change adding WHERE adding.id = c.entity_id
            AND adding.status = 'published' AND adding.new_name_es IS NOT NULL
        )
        OR EXISTS (SELECT FROM dispute_version WHERE dispute_id = entity_id)
        OR EXISTS (SELECT FROM place_name_version WHERE place_name_id = entity_id)
        OR EXISTS (SELECT FROM route_version WHERE route_id = entity_id)
        OR EXISTS (SELECT FROM resource_version WHERE resource_id = entity_id)
        OR EXISTS (SELECT FROM event_version WHERE event_id = entity_id)
        OR EXISTS (SELECT FROM war_version WHERE war_id = entity_id)
        OR EXISTS (SELECT FROM campaign_version WHERE campaign_id = entity_id))
      AND (object_id IS NULL OR EXISTS (SELECT FROM entity WHERE id = object_id))
      AND (into_id IS NULL OR EXISTS (SELECT FROM entity WHERE id = into_id))
      AND (used_by_id IS NULL OR EXISTS (SELECT FROM entity WHERE id = used_by_id))
      AND (refers_to_id IS NULL OR EXISTS (SELECT FROM entity WHERE id = refers_to_id))
      AND NOT EXISTS (${mergeOf(sql`c.entity_id, r.object_id, m.into_id, p.used_by_id, p.refers_to_id`)})
      AND NOT EXISTS (
        SELECT FROM (
          SELECT change_id, entity_id FROM change_route_state
          UNION ALL SELECT change_id, entity_id FROM change_route_stop
        ) s
        -- The others are only names.
        WHERE s.change_id = c.id AND s.entity_id IS NOT NULL AND (
          NOT EXISTS (SELECT FROM entity WHERE id = s.entity_id)
            AND NOT EXISTS (
              SELECT FROM change adding WHERE adding.id = s.entity_id
                AND adding.status = 'published' AND adding.new_name_es IS NOT NULL
            )
          OR EXISTS (${mergeOf(sql`s.entity_id`)})
        )
      )
      AND NOT EXISTS (
        SELECT FROM change_resource_entity s WHERE s.change_id = c.id AND (
          NOT EXISTS (SELECT FROM entity WHERE id = s.entity_id)
          OR EXISTS (${mergeOf(sql`s.entity_id`)})
        )
      )
  `.execute(database);
  if (!rows.length) throw fail('NOT_ON_MAP', 'What it changes is no longer on the map');
}

/** How many later ones, already published, say something else about the same. They stay on top. */
export async function countLater(database: Database, change: Change): Promise<number> {
  if (change.status !== 'published') return 0;
  const { rows } = await sql<{ total: number }>`
    WITH published AS (
      SELECT c.id, published_at, coalesce(entity_id, c.id) AS entity, type, object_id, both_ways,
        t.valid AS drawn, y.change_id IS NOT NULL AS is_city, r.valid AS related,
        n.valid AS named, n.is_general, n.name_es, n.name_en, h.change_id IS NOT NULL AS is_colour,
        d.change_id IS NOT NULL AS is_dispute, p.change_id IS NOT NULL AS is_place_name,
        w.change_id IS NOT NULL AS is_route, v.change_id IS NOT NULL AS is_event,
        z.change_id IS NOT NULL AS is_war, a.change_id IS NOT NULL AS is_campaign, k.change_id IS NOT NULL AS is_kind, b.change_id IS NOT NULL AS is_description, s.change_id IS NOT NULL AS is_resource, g.change_id IS NOT NULL AS is_stages
      FROM change c
      LEFT JOIN change_territory t ON t.change_id = c.id
      LEFT JOIN change_city y ON y.change_id = c.id
      LEFT JOIN change_relation r ON r.change_id = c.id
      LEFT JOIN change_name n ON n.change_id = c.id
      LEFT JOIN change_colour h ON h.change_id = c.id
      LEFT JOIN change_kind k ON k.change_id = c.id
      LEFT JOIN change_dispute d ON d.change_id = c.id
      LEFT JOIN change_place_name p ON p.change_id = c.id
      LEFT JOIN change_route w ON w.change_id = c.id
      LEFT JOIN change_dated_event v ON v.change_id = c.id
      LEFT JOIN change_war z ON z.change_id = c.id
      LEFT JOIN change_campaign a ON a.change_id = c.id
      LEFT JOIN change_description b ON b.change_id = c.id
      LEFT JOIN change_resource s ON s.change_id = c.id
      LEFT JOIN change_stages g ON g.change_id = c.id
      LEFT JOIN relation_type ON code = r.type
      WHERE c.status = 'published'
    )
    SELECT count(*)::int AS total FROM published own JOIN published later
      ON (later.published_at, later.id) > (own.published_at, own.id)
    WHERE own.id = ${change.id} AND CASE
      WHEN own.is_city THEN later.is_city AND later.entity = own.entity
      WHEN own.is_dispute THEN later.is_dispute AND later.entity = own.entity
      WHEN own.is_place_name THEN later.is_place_name AND later.entity = own.entity
      WHEN own.is_route THEN later.is_route AND later.entity = own.entity
      WHEN own.is_resource THEN later.is_resource AND later.entity = own.entity
      WHEN own.is_event THEN later.is_event AND later.entity = own.entity
      WHEN own.is_war THEN later.is_war AND later.entity = own.entity
      WHEN own.is_campaign THEN later.is_campaign AND later.entity = own.entity
      WHEN own.is_stages THEN later.is_stages AND later.entity = own.entity
      WHEN own.is_kind THEN later.is_kind AND later.entity = own.entity
      WHEN own.is_description THEN later.is_description AND later.entity = own.entity
      WHEN own.is_colour THEN later.is_colour AND later.entity = own.entity
      WHEN own.named IS NOT NULL THEN later.entity = own.entity AND later.is_general = own.is_general
        AND (own.is_general OR later.named && own.named)
        AND (num_nonnulls(own.name_es, later.name_es) = 2
          OR num_nonnulls(own.name_en, later.name_en) = 2)
      WHEN own.drawn IS NOT NULL THEN later.entity = own.entity AND later.drawn && own.drawn
      ELSE later.type = own.type AND later.related && own.related AND (
        (later.entity = own.entity AND (own.type = 'located_in' OR later.object_id = own.object_id))
        OR (own.both_ways AND later.entity = own.object_id AND later.object_id = own.entity)
      )
    END
  `.execute(database);
  return rows[0]?.total ?? 0;
}

/**
 * A state that a change adds takes its id. Others can change it afterwards. And what a merge has
 * copied from a state does not change with it, so the merge goes first.
 */
async function requireUnused(database: Database, id: string): Promise<void> {
  const { rows } = await sql`
    SELECT FROM change c LEFT JOIN change_relation r ON r.change_id = c.id
    LEFT JOIN change_merge m ON m.change_id = c.id
    LEFT JOIN change_place_name p ON p.change_id = c.id
    WHERE (status = 'published' AND (
        ${id}::uuid IN (entity_id, object_id, into_id, used_by_id, refers_to_id)
        OR EXISTS (SELECT FROM change_route_state WHERE change_id = c.id AND entity_id = ${id})
        OR EXISTS (SELECT FROM change_route_stop WHERE change_id = c.id AND entity_id = ${id})
        OR EXISTS (SELECT FROM change_resource_entity WHERE change_id = c.id AND entity_id = ${id})
      ))
      OR (c.id = ${id} AND EXISTS (${mergeOf(sql`c.entity_id, r.object_id, m.into_id`)}))
    LIMIT 1
  `.execute(database);
  if (rows.length) throw fail('IN_USE', 'Undo first the later changes to what it added');
}
