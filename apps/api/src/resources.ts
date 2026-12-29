import type { Database } from '@histograph/db';
import { fromPostgresYear } from '@histograph/domain';
import { type RawBuilder, sql } from 'kysely';
import { badInput } from './errors.ts';
import { years } from './period.ts';

export type ResourceKind = 'video' | 'article' | 'monograph' | 'reconstruction';

interface Details {
  kind: ResourceKind;
  title: string;
  url: string | null;
  authors: string | null;
  year: number | null;
  language: string | null;
  publisher: string | null;
  minutes: number | null;
  doi: string | null;
  isbn: string | null;
  licence: string | null;
  position: number | null;
}
/** A video, an article, a monograph or a 3D reconstruction. It is not an entity. */
export interface Resource extends Details {
  /** Nothing for one that is not on the map yet. */
  slug: string | null;
  /** The years that it is about. Nothing for all the ones of its cards. */
  from: number | null;
  to: number | null;
  /** The cards that have it. The ones that are no longer on the map are not here. */
  entities: { slug: string; name: string }[];
}

const columns = (slug: RawBuilder<unknown>, entities: RawBuilder<unknown>) => sql`
  ${slug} AS slug, r.kind, r.title, r.url, r.authors, r.year, r.language, r.publisher, r.minutes,
  r.doi, r.isbn, r.licence, r.position, ${years(sql`r.about`)}, (
    SELECT coalesce(json_agg(json_build_object('slug', slug, 'name', name) ORDER BY place), '[]')
    FROM (
      SELECT e.slug, coalesce(name_of(e.id, 'es'), name_of(e.id, 'en'), e.slug) AS name,
        min(linked.position) AS place
      FROM (${entities}) AS linked JOIN entity e ON e.id = current_entity(linked.entity_id)
      GROUP BY e.id
    ) AS cards
  ) AS entities
`;
const published = columns(
  sql`r.slug`,
  sql`SELECT position, entity_id FROM resource_entity WHERE version_id = r.version_id`,
);
/** The ones without a place go after the others, by name. */
const inOrder = sql`r.kind, r.position NULLS LAST, r.title, r.slug`;

const toResource = <Row extends Resource>({ from, to, ...row }: Row) => ({
  ...row,
  from: from === null ? null : fromPostgresYear(from),
  to: to === null ? null : fromPostgresYear(to),
});

export async function listResources(database: Database): Promise<Resource[]> {
  const { rows } = await sql<Resource>`
    SELECT ${published} FROM resource r ORDER BY r.title, r.slug
  `.execute(database);
  return rows.map(toResource);
}

export async function findResource(database: Database, slug: string): Promise<Resource | null> {
  const { rows } = await sql<Resource>`
    SELECT ${published} FROM resource r WHERE r.slug = ${slug}
  `.execute(database);
  return rows[0] ? toResource(rows[0]) : null;
}

/** What a change says of it. */
export async function resourceOfChange(database: Database, change: string): Promise<Resource> {
  const linked = sql`SELECT position, entity_id FROM change_resource_entity WHERE change_id = r.change_id`;
  const { rows } = await sql<Resource>`
    SELECT ${columns(sql`v.slug`, linked)}
    FROM change_resource r JOIN change c ON c.id = r.change_id
    LEFT JOIN resource_version v ON v.resource_id = c.entity_id AND v.current
    WHERE r.change_id = ${change}
  `.execute(database);
  if (!rows[0]) throw new Error(`The change ${change} has no resource`);
  return toResource(rows[0]);
}

/** The ones of each card, in the order in which it shows them. */
export async function resourcesOf(
  database: Database,
  ids: readonly string[],
): Promise<(Resource & { key: string })[]> {
  const { rows } = await sql<Resource & { key: string }>`
    SELECT cards.key, ${published}
    FROM (
      SELECT DISTINCT current_entity(entity_id) AS key, version_id FROM resource_entity
    ) AS cards JOIN resource r USING (version_id)
    WHERE cards.key = ANY(${ids}::uuid[])
    ORDER BY ${inOrder}
  `.execute(database);
  return rows.map(toResource);
}

type Text = string | null | undefined;
type Whole = number | null | undefined;

const wrong = (column: string, message: string) => badInput(message, { column });

export function readWhole(name: string, value: Whole, min: number, max: number): number | null {
  if (value === null || value === undefined) return null;
  if (value < min || value > max) throw wrong(name, `"${name}" goes from ${min} to ${max}`);
  return value;
}

export function readLanguage(value: Text): string | null {
  const code = value?.trim().toLowerCase();
  if (!code) return null;
  if (!/^[a-z]{2,3}$/.test(code)) throw wrong('language', '"language" is a code such as "es"');
  return code;
}

/** Many copy it with the address that leads to it. */
export function readDoi(value: Text): string | null {
  const doi = value?.trim().replace(/^(https?:\/\/(dx\.)?doi\.org\/|doi:\s*)/i, '');
  if (!doi) return null;
  if (doi.length > 200 || !/^10\.\d{4,9}\/\S+$/.test(doi)) {
    throw wrong('doi', '"doi" looks like 10.1000/182');
  }
  return doi;
}

/** With its hyphens, if it has them. Its last digit tells when another one is wrong. */
export function readIsbn(value: Text): string | null {
  const isbn = value?.trim().toUpperCase();
  if (!isbn) return null;
  const digits = [...isbn.replace(/[\s-]/g, '')].map((one) => (one === 'X' ? 10 : Number(one)));
  const plain = digits.map((digit) => (digit === 10 ? 'X' : digit)).join('');
  const total = digits.reduce(
    (sum, digit, i) => sum + digit * (digits.length === 10 ? 10 - i : i % 2 ? 3 : 1),
    0,
  );
  const isRight = /^\d{9}[\dX]$/.test(plain)
    ? total % 11 === 0
    : /^\d{13}$/.test(plain) && total % 10 === 0;
  if (!isRight) throw wrong('isbn', '"isbn" is not an ISBN');
  return isbn;
}

/** What only some of them have. */
const ONLY = {
  minutes: 'video',
  doi: 'article',
  isbn: 'monograph',
  licence: 'reconstruction',
} as const;

/** Throws if something is missing, or is not of its kind. */
export function requireComplete(details: Pick<Details, 'kind' | 'url' | keyof typeof ONLY>): void {
  for (const [name, kind] of Object.entries(ONLY) as [keyof typeof ONLY, ResourceKind][]) {
    if (details[name] !== null && details.kind !== kind) {
      throw wrong(name, `Only a ${kind} has "${name}"`);
    }
  }
  const isFound = details.kind === 'monograph' || details.doi !== null;
  if (!details.url && !isFound) throw wrong('url', 'It needs a web address');
}
