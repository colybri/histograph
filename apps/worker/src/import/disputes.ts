import type { Database } from '@histograph/db';
import { toPostgresRange } from '@histograph/domain';
import { sql } from 'kysely';
import { type Source, saveSource, stableId } from './source.ts';

/** data/disputes.json. Years are astronomical and both ends are included. */
export interface Dispute {
  slug: string;
  es: string;
  en: string;
  /** Codes of Natural Earth, whose shapes together are the disputed land. */
  areas: string[];
  from: number;
  /** Without it, the dispute goes on. */
  to?: number;
  reference: string;
  parties: {
    role: 'controls' | 'claims';
    name: string;
    /** Its address on the map, if it is a state there. */
    state?: string;
    from?: number;
    to?: number;
  }[];
}

/** Replaces the disputes. It goes after the import of the states, which are their parties. */
export async function importDisputes(
  database: Database,
  source: Source,
  file: Buffer,
  disputes: readonly Dispute[],
): Promise<number> {
  const { features } = JSON.parse(file.toString()) as {
    features: { properties: { BRK_A3: string }; geometry: unknown }[];
  };
  const shapes = new Map(features.map((f) => [f.properties.BRK_A3, JSON.stringify(f.geometry)]));

  return database.transaction().execute(async (tx) => {
    const sourceId = await saveSource(tx, source);
    const { rows } = await sql<{ slug: string; id: string; last: number }>`
      SELECT slug, id, (SELECT max(extract(year FROM upper(valid) - 1))::int FROM territory_version) AS last
      FROM entity WHERE kind = 'polity'
    `.execute(tx);
    const states = new Map(rows.map(({ slug, id }) => [slug, id]));
    // The end of the map is the end of what it can say.
    const end = rows[0]?.last ?? 0;

    await tx.deleteFrom('dispute_version').execute();
    for (const { slug, es, en, areas, from, to = end, reference, parties } of disputes) {
      const id = stableId('dispute', slug);
      const geometries = areas.map((area) => {
        const shape = shapes.get(area);
        if (!shape) throw new Error(`${slug}: the file has no area ${area}`);
        return shape;
      });
      await sql`
        INSERT INTO dispute_version (id, dispute_id, slug, name_es, name_en, valid, geom, reference_url)
        SELECT ${id}, ${id}, ${slug}, ${es}, ${en}, ${toPostgresRange(from, to)}::daterange,
          ST_Multi(ST_CollectionExtract(ST_Union(ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON(shape), 4326))), 3)),
          ${reference}
        FROM unnest(${geometries}::text[]) AS shape
      `.execute(tx);
      await tx
        .insertInto('dispute_party')
        .values(
          parties.map((party, position) => {
            const entity = party.state === undefined ? null : states.get(party.state);
            if (entity === undefined) throw new Error(`${slug}: there is no state ${party.state}`);
            return {
              version_id: id,
              role: party.role,
              position,
              name: party.name,
              entity_id: entity,
              valid: toPostgresRange(party.from ?? from, party.to ?? to),
            };
          }),
        )
        .execute();
      await tx
        .insertInto('citation')
        .values({ source_id: sourceId, dispute_version_id: id, locator: areas.join(', ') })
        .execute();
    }
    return disputes.length;
  });
}
