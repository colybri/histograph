import type { Database } from '@histograph/db';
import { sql } from 'kysely';
import type { Viewer } from './auth.ts';
import { openBatch, stepBatch } from './batches.ts';
import { stepChange } from './change-steps.ts';
import { saveKindChange, saveMergeChange, saveNameChange } from './changes.ts';
import { mergeStates } from './merges.ts';
import { inTransaction } from './transaction.ts';

/** data/arrangement.json: what was decided about the entities that the sources brought. */
export interface Arrangement {
  /** States that are one. Its names in each period become its stages. */
  merges: Merge[];
  /** Entities that will be regions, and are one. */
  regionMerges: Merge[];
  /** States that are regions. Their links with the states that they were part of stay. */
  regions: string[];
}
interface Merge {
  /** What the whole is called. */
  name: string;
  /** Without it, the last name of the state is already the one of the whole. */
  englishName?: string;
  into: string;
  others: string[];
  /** The title in the Spanish Wikipedia of the article that tells that history. */
  article: string;
}

const NOTE = 'Decidido al ordenar los estados importados';

/**
 * Publishes what was decided as changes of an administrator, so each one can be undone from the
 * panel. What someone has already done is left as it is, so it can run again.
 */
export async function arrange(
  database: Database,
  viewer: Viewer,
  { merges, regionMerges, regions }: Arrangement,
): Promise<{ merged: number; turned: number }> {
  return inTransaction(database, async (transaction) => {
    const waiting = await waitingOf(transaction);
    let merged = 0;
    let turned = 0;

    for (const { name, englishName, into, others, article } of merges) {
      const left = others.filter((slug) => waiting.get(slug) === 'polity');
      if (!left.length || waiting.get(into) !== 'polity') continue;
      const merge = { state: into, others: left, source: sourceOf(article), note: NOTE };
      const { id } = await mergeStates(
        transaction,
        viewer,
        merge,
        englishName ? { name, englishName } : undefined,
      );
      await publish(transaction, viewer, id);
      merged += left.length;
    }
    for (const { name, englishName = name, into, others, article } of regionMerges) {
      const kind = waiting.get(into);
      const left = others.filter((slug) => kind && waiting.get(slug) === kind);
      if (!left.length) continue;
      const { id, origin } = await openBatch(transaction, viewer, 'merge', name);
      for (const slug of left) {
        const merge = { slug, into, source: sourceOf(article), note: NOTE };
        await saveMergeChange(transaction, viewer, null, merge, origin());
      }
      const general = { slug: into, name, englishName, isGeneral: true, from: 1, to: 1 };
      const change = { ...general, source: sourceOf(article), note: NOTE };
      await saveNameChange(transaction, viewer, null, change, origin());
      await publish(transaction, viewer, id);
      merged += left.length;
    }
    for (const slug of regions) {
      if (waiting.get(slug) !== 'polity') continue;
      const change = { slug, isRegion: true, note: NOTE };
      const { id } = await saveKindChange(transaction, viewer, null, change);
      await stepChange(transaction, viewer, id, 'submit', '');
      await stepChange(transaction, viewer, id, 'publish', '');
      turned++;
    }
    return { merged, turned };
  });
}

async function publish(database: Database, viewer: Viewer, batch: string): Promise<void> {
  await stepBatch(database, viewer, batch, 'submit', '');
  await stepBatch(database, viewer, batch, 'publish', '');
}

const sourceOf = (article: string) => ({
  title: `Wikipedia: ${article}`,
  url: `https://es.wikipedia.org/wiki/${encodeURIComponent(article.replaceAll(' ', '_'))}`,
  locator: '',
});

/**
 * The kind of each entity on the map. Without the ones that a published change already merges or
 * turns into something else, even if the map does not show it yet.
 */
async function waitingOf(database: Database): Promise<Map<string, string>> {
  const { rows } = await sql<{ slug: string; kind: string }>`
    SELECT slug, kind FROM entity e
    WHERE kind IN ('polity', 'region') AND status = 'published' AND NOT EXISTS (
      SELECT FROM change c
      LEFT JOIN change_merge m ON m.change_id = c.id
      LEFT JOIN change_kind k ON k.change_id = c.id
      WHERE c.entity_id = e.id AND c.status = 'published' AND c.applied_at IS NULL
        AND (m.change_id IS NOT NULL OR k.change_id IS NOT NULL)
    )
  `.execute(database);
  return new Map(rows.map(({ slug, kind }) => [slug, kind]));
}
