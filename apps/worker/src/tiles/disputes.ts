import type { Database } from '@histograph/db';
import { fromPostgresYear } from '@histograph/domain';
import { sql } from 'kysely';

/** All the disputes of all the years: they are few, and only of the last centuries. */
export interface DisputesFile {
  type: 'FeatureCollection';
  features: {
    type: 'Feature';
    /** Its position in the list. */
    id: number;
    geometry: { type: 'MultiPolygon'; coordinates: [number, number][][][] };
    properties: {
      slug: string;
      name: string;
      from: number;
      to: number;
      /** Where its dates and its parties are explained. Its source, if a member has changed it. */
      reference: string | null;
      /** The title of that source. Nothing for an imported one. */
      source: string | null;
      parties: {
        role: 'controls' | 'claims';
        name: string;
        /** Its address on the map, or null if it is not a state there. */
        state: string | null;
        from: number;
        to: number;
      }[];
    };
  }[];
}

type Properties = DisputesFile['features'][number]['properties'];

/** In degrees: less than a pixel at the closest zoom. */
const TOLERANCE = 0.003;

export async function buildDisputes(database: Database): Promise<DisputesFile> {
  const { rows } = await sql<Properties & { geometry: string }>`
    SELECT d.slug, name_es AS name,
      coalesce(reference_url, nullif(s.url, '')) AS reference,
      CASE WHEN reference_url IS NULL THEN s.title END AS source,
      extract(year FROM lower(d.valid))::int AS "from",
      extract(year FROM upper(d.valid) - 1)::int AS "to",
      ST_AsGeoJSON(ST_Multi(ST_SimplifyPreserveTopology(geom, ${TOLERANCE})), 4) AS geometry,
      (
        SELECT coalesce(json_agg(json_build_object(
          'role', role, 'name', p.name, 'state', e.slug,
          'from', extract(year FROM lower(p.valid))::int,
          'to', extract(year FROM upper(p.valid) - 1)::int
        ) ORDER BY position), '[]')
        FROM dispute_party p LEFT JOIN entity e ON e.id = current_entity(p.entity_id) WHERE p.version_id = d.version_id
      ) AS parties
    -- The large ones go first, so that the small ones end up on top.
    FROM dispute d
    JOIN citation c ON c.dispute_version_id = d.version_id JOIN source s ON s.id = c.source_id
    ORDER BY ST_Area(geom) DESC, d.slug
  `.execute(database);
  const years = ({ from, to }: { from: number; to: number }) => ({
    from: fromPostgresYear(from),
    to: fromPostgresYear(to),
  });
  return {
    type: 'FeatureCollection',
    features: rows.map(({ geometry, parties, ...row }, id) => ({
      type: 'Feature',
      id,
      geometry: JSON.parse(geometry),
      properties: {
        ...row,
        ...years(row),
        parties: parties.map((party) => ({ ...party, ...years(party) })),
      },
    })),
  };
}
