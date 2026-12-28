import { readFile } from 'node:fs/promises';
import { sql } from 'kysely';
import type { Database } from '../src/index.ts';
import model from './model.json' with { type: 'json' };

interface Column {
  name: string;
  type: string;
  required: boolean;
  key: boolean;
  /** The column that it points to, as in `entity.id`. */
  to: string | null;
  /** Whether the database checks that it is there. */
  checked: boolean;
  /** The only values that it takes. */
  values: string[];
  text: string;
}
interface Table {
  name: string;
  view: boolean;
  group: string;
  text: string;
  columns: Column[];
}

interface Described {
  group: string;
  text: string;
  columns?: Record<string, string>;
}
const descriptions: Record<string, Described> = model.tables;
const common: Record<string, string> = model.common;
const links: Record<string, string> = model.links;

/**
 * The tables of a database with all its migrations, with what model.json says of them. It fails if
 * something has no description, or if one is of something that is gone.
 */
export async function readTables(database: Database): Promise<Table[]> {
  // What the extensions and Kysely add is not part of the model.
  const { rows } = await sql<{
    table: string;
    view: boolean;
    name: string;
    type: string;
    required: boolean;
    key: boolean;
    to: string | null;
    checks: string[];
  }>`
    SELECT c.relname AS table, c.relkind = 'v' AS view, a.attname AS name, a.attnotnull AS required,
      format_type(a.atttypid, a.atttypmod) AS type,
      EXISTS (
        SELECT FROM pg_constraint WHERE conrelid = c.oid AND contype = 'p' AND a.attnum = ANY (conkey)
      ) AS key,
      (
        SELECT f.relname || '.' || fa.attname
        FROM pg_constraint k
        JOIN pg_class f ON f.oid = k.confrelid
        JOIN pg_attribute fa ON fa.attrelid = f.oid
          AND fa.attnum = k.confkey[array_position(k.conkey, a.attnum)]
        WHERE k.conrelid = c.oid AND k.contype = 'f' AND a.attnum = ANY (k.conkey)
        ORDER BY cardinality(k.conkey), k.conname LIMIT 1
      ) AS to,
      ARRAY(
        SELECT pg_get_constraintdef(oid) FROM pg_constraint
        WHERE conrelid = c.oid AND contype = 'c' AND a.attnum = conkey[1]
        ORDER BY conname
      ) AS checks
    FROM pg_class c JOIN pg_attribute a ON a.attrelid = c.oid
    WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'v')
      AND a.attnum > 0 AND NOT a.attisdropped AND c.relname NOT LIKE 'kysely%'
      AND NOT EXISTS (SELECT FROM pg_depend WHERE objid = c.oid AND deptype = 'e')
    ORDER BY c.relname, a.attnum
  `.execute(database);

  const problems: string[] = [];
  const tables = [...Map.groupBy(rows, ({ table }) => table)].map(([name, columns]): Table => {
    const described = descriptions[name];
    if (!described) problems.push(`${name} has no description`);
    const { group = '', text = '', columns: own = {} } = described ?? {};
    for (const column of Object.keys(own)) {
      if (!columns.some((one) => one.name === column)) problems.push(`${name}.${column} is gone`);
    }
    return {
      ...{ name, group, text, view: columns[0]?.view ?? false },
      columns: columns.map(({ name: column, type, required, key, to, checks }) => {
        const says = own[column] ?? common[column];
        if (!says) problems.push(`${name}.${column} has no description`);
        return {
          ...{ name: column, type, required, key, checked: to !== null, text: says ?? '' },
          to: to ?? links[`${name}.${column}`] ?? null,
          values: valuesOf(column, checks),
        };
      }),
    };
  });
  for (const name of Object.keys(descriptions)) {
    if (!tables.some((table) => table.name === name)) problems.push(`${name} is gone`);
  }
  if (problems.length)
    throw new Error(`Correct packages/db/docs/model.json: ${problems.join(', ')}`);
  return tables;
}

/** From `CHECK ((kind = ANY (ARRAY['road'::text, 'river'::text])))`, or the same with `<@`. */
function valuesOf(column: string, checks: string[]): string[] {
  for (const check of checks) {
    const [, list] =
      check.match(new RegExp(`\\(${column} (?:= ANY \\(|<@ )ARRAY\\[([^\\]]+)\\]`)) ?? [];
    if (list) return [...list.matchAll(/'([^']+)'/g)].map(([, value = '']) => value);
  }
  return [];
}

/** A page that opens on its own, without a server. */
export async function writePage(database: Database): Promise<string> {
  const tables = await readTables(database);
  const { groups, diagrams, flow, concepts } = model;
  const data = JSON.stringify({ tables, groups, diagrams, flow, concepts });
  const page = await readFile(new URL('page.html', import.meta.url), 'utf8');
  return page.replace('"DATA"', () => data.replaceAll('<', '\\u003c'));
}
