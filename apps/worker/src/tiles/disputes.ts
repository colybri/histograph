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
      /** Where its dates and its parties are explained. */
      reference: string;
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
    SELECT d.slug, name_es AS name, reference_url AS reference,
      extract(year FROM lower(d.valid))::int AS "from",
      extract(year FROM upper(d.valid) - 1)::int AS "to",
      ST_AsGeoJSON(ST_Multi(ST_SimplifyPreserveTopology(geom, ${TOLERANCE})), 4) AS geometry,
      (
        SELECT json_agg(json_build_object(
          'role', role, 'name', p.name, 'state', e.slug,
          'from', extract(year FROM lower(p.valid))::int,
          'to', extract(year FROM upper(p.valid) - 1)::int
        ) ORDER BY position)
        FROM dispute_party p LEFT JOIN entity e ON e.id = p.entity_id WHERE dispute_id = d.id
      ) AS parties
    -- The large ones go first, so that the small ones end up on top.
    FROM dispute d ORDER BY ST_Area(geom) DESC, d.slug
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
