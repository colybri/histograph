import { toAstronomicalYear } from '@histograph/domain';
import { parse } from 'csv-parse/sync';
import type {
  CityChangeInput,
  RelationChangeInput,
  RouteChangeInput,
  StateChangeInput,
} from './changes.ts';
import { CAUSES, CERTAINTIES, DIRECTIONS, MEDIUMS } from './routes.ts';
import type { StageInput } from './stages.ts';

/** What is wrong with a row. The panel has a sentence for each one. */
export type Problem =
  | 'not_readable'
  | 'empty'
  | 'too_many'
  | 'unknown_column'
  | 'missing'
  | 'not_a_year'
  | 'years_order'
  | 'not_a_number'
  | 'not_an_option'
  | 'slug_or_name'
  | 'only_new'
  | 'wrong_shape'
  | 'not_on_map'
  | 'invalid';

export interface RowError {
  /** As a spreadsheet counts them, or the number of the feature. Nothing for the whole file. */
  row: number | null;
  column: string | null;
  problem: Problem;
  /** For programmers, in English. */
  message: string;
}
export type RowChange =
  | { row: number; kind: 'state'; input: StateChangeInput; stage: StageInput | null }
  | { row: number; kind: 'city'; input: CityChangeInput }
  | { row: number; kind: 'relation'; input: RelationChangeInput }
  /** Its states can be the names of the ones that the same file adds. */
  | { row: number; kind: 'route'; input: RouteChangeInput };

export type Format = 'geojson' | 'csv';
export const MAX_ROWS = 2000;

const COLUMNS = [
  ...['kind', 'slug', 'name', 'englishName', 'wikidataId', 'description', 'from', 'to'],
  ...['stage', 'stageEnglishName', 'stageDescription', 'stageFrom', 'stageTo'],
  ...['longitude', 'latitude', 'since', 'precision', 'type', 'object', 'holds'],
  ...[
    'states',
    'participants',
    'resource',
    'causes',
    'subtype',
    'otherKinds',
    'medium',
    'certainty',
    'direction',
    'importance',
  ],
  ...['sourceTitle', 'sourceUrl', 'locator', 'note'],
] as const;
type Column = (typeof COLUMNS)[number];
/** Geographic programs number the features on their own. */
const IGNORED = ['id', 'fid'];

const SINCE = ['founded', 'recorded', 'occupied', 'person', 'capital'] as const;
const STATE_KINDS = ['state', 'culture', 'region'] as const;
const PLACE_KINDS = ['city', 'site'] as const;
const ROUTE_CLASSES = [
  ...(['trade', 'military', 'exploration', 'migration', 'cultural', 'road'] as const),
];
const ROUTE_KINDS = [...ROUTE_CLASSES, 'river' as const];
const PRECISIONS = ['approximate', 'moderate', 'legal'] as const;
const YES = ['true', 'yes', 'sí', 'si', '1'];
const NO = ['false', 'no', '0'];

class Wrong extends Error {
  readonly problem: Problem;
  readonly column: string | null;

  constructor(problem: Problem, column: string | null, message: string) {
    super(message);
    this.problem = problem;
    this.column = column;
  }
}

interface Row {
  row: number;
  values: Partial<Record<Column, string>>;
  geometry: Geometry;
}
type Geometry = { type?: unknown; coordinates?: unknown } | null;

/** All the changes of a file, and everything that is wrong with it. */
export function readBatchFile(
  format: Format,
  content: Uint8Array,
): { changes: RowChange[]; errors: RowError[] } {
  const changes: RowChange[] = [];
  const errors: RowError[] = [];
  const attempt = (row: number | null, action: () => void) => {
    try {
      action();
    } catch (error) {
      if (!(error instanceof Wrong)) throw error;
      errors.push({ row, column: error.column, problem: error.problem, message: error.message });
    }
  };
  attempt(null, () => {
    const rows = { csv: readCsv, geojson: readGeoJson }[format](decode(content));
    if (!rows.length) throw new Wrong('empty', null, 'The file has no rows');
    if (rows.length > MAX_ROWS) {
      throw new Wrong('too_many', null, `The file has more than ${MAX_ROWS} rows`);
    }
    for (const row of rows) attempt(row.row, () => changes.push(readRow(row)));
  });
  return { changes, errors };
}

/** Spreadsheets on Windows still save CSV files in its old encoding. */
function decode(content: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(content);
  } catch {
    return new TextDecoder('windows-1252').decode(content);
  }
}

function toColumn(header: string): Column | null {
  const wanted = header.trim().toLowerCase();
  if (!wanted || IGNORED.includes(wanted)) return null;
  const column = COLUMNS.find((name) => name.toLowerCase() === wanted);
  if (!column) {
    throw new Wrong('unknown_column', header.trim(), `The columns are ${COLUMNS.join(', ')}`);
  }
  return column;
}

function readCsv(text: string): Row[] {
  const header = text.slice(0, text.search(/[\r\n]|$/));
  // A spreadsheet in Spanish separates with semicolons, because it writes decimals with commas.
  const delimiter = [',', ';', '\t'].reduce((best, next) =>
    header.split(next).length > header.split(best).length ? next : best,
  );
  let records: string[][];
  try {
    records = parse(text, { delimiter, relax_column_count: true, skip_empty_lines: false });
  } catch (error) {
    throw new Wrong('not_readable', null, (error as Error).message);
  }
  const columns = (records.shift() ?? []).map(toColumn);
  return records.flatMap((record, index) => {
    if (record.every((value) => !value.trim())) return [];
    const values: Row['values'] = {};
    record.forEach((value, position) => {
      const column = columns[position];
      if (column) values[column] = value.trim();
    });
    // The first row is the header.
    return [{ row: index + 2, values, geometry: null }];
  });
}

function readGeoJson(text: string): Row[] {
  let file: { type?: unknown; features?: unknown } | null;
  try {
    file = JSON.parse(text);
  } catch (error) {
    throw new Wrong('not_readable', null, (error as Error).message);
  }
  if (file?.type !== 'FeatureCollection' || !Array.isArray(file.features)) {
    throw new Wrong('not_readable', null, 'The file is not a GeoJSON FeatureCollection');
  }
  return file.features.map((feature, index) => {
    const { properties, geometry } = (feature ?? {}) as {
      properties?: object;
      geometry?: Geometry;
    };
    const values: Row['values'] = {};
    for (const [name, value] of Object.entries(properties ?? {})) {
      const column = toColumn(name);
      if (column && value !== null) values[column] = String(value).trim();
    }
    return { row: index + 1, values, geometry: geometry ?? null };
  });
}

function readRow({ row, values, geometry }: Row): RowChange {
  const required = (column: Column): string => {
    const value = values[column];
    if (!value) throw new Wrong('missing', column, `"${column}" is empty`);
    return value;
  };
  const oneOf = <Option extends string>(
    column: Column,
    value: string,
    options: readonly Option[],
  ): Option => {
    const found = options.find((name) => name === value.toLowerCase());
    if (!found) throw new Wrong('not_an_option', column, `It can be ${options.join(', ')}`);
    return found;
  };
  const option = <Option extends string>(column: Column, options: readonly Option[]): Option =>
    oneOf(column, required(column), options);
  /** Several values in one cell. */
  const list = (column: Column): string[] =>
    (values[column] ?? '')
      .split('|')
      .map((value) => value.trim())
      .filter(Boolean);
  const entity = () => {
    if (Boolean(values.slug) === Boolean(values.name)) {
      throw new Wrong('slug_or_name', 'slug', 'Either "slug" or "name", and not both');
    }
    const fresh = values.slug
      ? null
      : {
          name: required('name'),
          englishName: required('englishName'),
          wikidataId: values.wikidataId ?? null,
          description: values.description ?? null,
        };
    if (values.slug && values.description) {
      throw new Wrong('only_new', 'description', 'Only what is new takes its description here');
    }
    return { slug: values.slug ?? null, fresh };
  };

  const [from, to] = [readYear('from', required('from')), readYear('to', required('to'))];
  if (to < from) throw new Wrong('years_order', 'to', '"to" is before "from"');
  const common = {
    ...{ from, to },
    source: {
      title: required('sourceTitle'),
      url: values.sourceUrl ?? null,
      locator: values.locator ?? '',
    },
    note: values.note ?? null,
  };

  if (values.type) {
    const holds = (values.holds || 'true').toLowerCase();
    if (![...YES, ...NO].includes(holds)) {
      throw new Wrong('not_an_option', 'holds', 'It can be true or false');
    }
    return {
      ...{ row, kind: 'relation' },
      input: {
        ...common,
        ...{ subject: required('slug'), object: required('object') },
        ...{ type: values.type.toLowerCase(), holds: YES.includes(holds) },
      },
    };
  }

  if (geometry?.type === 'LineString' || geometry?.type === 'MultiLineString') {
    if (values.slug) throw new Wrong('only_new', 'slug', 'A file only brings new routes');
    const flat = withoutHeight(geometry.coordinates);
    const lines = geometry.type === 'LineString' ? [flat] : Array.isArray(flat) ? flat : [];
    if (!lines.length) throw new Wrong('wrong_shape', null, 'A route has at least one line');
    /** The same for all its lines. */
    const details = {
      medium: values.medium ? option('medium', MEDIUMS) : null,
      certainty: values.certainty ? option('certainty', CERTAINTIES) : null,
      direction: values.direction ? option('direction', DIRECTIONS) : null,
      importance: values.importance ? Number(option('importance', ['1', '2', '3'])) : null,
    };
    return {
      ...{ row, kind: 'route' },
      input: {
        ...common,
        ...{ kind: option('kind', ROUTE_KINDS), name: required('name'), holds: true },
        englishName: values.englishName ?? null,
        description: values.description ?? null,
        goods: list('resource').map((name) => ({ name })),
        causes: list('causes').map((cause) => oneOf('causes', cause, CAUSES)),
        subtype: values.subtype ?? null,
        otherKinds: list('otherKinds').map((kind) => oneOf('otherKinds', kind, ROUTE_CLASSES)),
        legs: lines.map((coordinates) => ({
          ...{ line: { type: 'LineString', coordinates }, ...details },
        })),
        states: [
          ...list('states').map((slug) => ({ slug })),
          ...list('participants').map((name) => ({ name })),
        ],
      },
    };
  }

  const { slug, fresh } = entity();
  const kindOf = <Kind extends string>(kinds: readonly [Kind, ...Kind[]]) =>
    values.kind ? option('kind', kinds) : kinds[0];
  if (geometry?.type === 'Polygon' || geometry?.type === 'MultiPolygon') {
    const flat = withoutHeight(geometry.coordinates);
    const kind = kindOf(STATE_KINDS);
    const stageYear = (column: 'stageFrom' | 'stageTo', year: number) =>
      values[column] ? readYear(column, values[column]) : year;
    return {
      ...{ row, kind: 'state' },
      input: {
        ...common,
        ...{ slug },
        newState: fresh && {
          ...fresh,
          ...{ isRegion: kind === 'region', isCulture: kind === 'culture' },
        },
        borderPrecision: option('precision', PRECISIONS),
        borders: {
          type: 'MultiPolygon',
          coordinates: geometry.type === 'Polygon' ? [flat] : flat,
        },
      },
      stage: values.stage
        ? {
            name: values.stage,
            englishName: required('stageEnglishName'),
            description: values.stageDescription ?? null,
            ...{ from: stageYear('stageFrom', from), to: stageYear('stageTo', to) },
          }
        : null,
    };
  }
  if (geometry && geometry.type !== 'Point') {
    throw new Wrong(
      'wrong_shape',
      null,
      'A state is a Polygon or a MultiPolygon, a city a Point, and a route a LineString',
    );
  }
  const point = Array.isArray(geometry?.coordinates) ? geometry.coordinates : [];
  const degrees = (column: 'longitude' | 'latitude', drawn: unknown, limit: number) => {
    // With a comma, as a spreadsheet in Spanish writes them.
    const value = geometry ? Number(drawn) : Number(required(column).replace(',', '.'));
    if (!(Math.abs(value) <= limit)) {
      throw new Wrong('not_a_number', column, `It goes from -${limit} to ${limit}`);
    }
    return value;
  };
  return {
    ...{ row, kind: 'city' },
    input: {
      ...common,
      ...{ slug, newCity: fresh && { ...fresh, isSite: kindOf(PLACE_KINDS) === 'site' } },
      longitude: degrees('longitude', point[0], 180),
      latitude: degrees('latitude', point[1], 90),
      since: option('since', SINCE),
    },
  };
}

/**
 * "117", "500 BC" or "500 a. C.". Without negative numbers or a year 0, because each file would
 * mean something else with them.
 */
function readYear(column: Column, text: string): number {
  const [, year, era = ''] =
    text.match(/^(\d{1,4})\s*(BCE?|AD|CE|[ad]\.?\s*(?:de\s+)?C\.?)?$/i) ?? [];
  if (!year || Number(year) < 1) {
    throw new Wrong('not_a_year', column, 'Years look like 117 or 500 BC');
  }
  const before = /^(b|a\.?\s*(de\s+)?c)/i.test(era);
  return toAstronomicalYear({ year: Number(year), era: before ? 'BC' : 'AD' });
}

/** Some programs add the height to each point. */
const withoutHeight = (value: unknown): unknown =>
  !Array.isArray(value)
    ? value
    : typeof value[0] === 'number'
      ? value.slice(0, 2)
      : value.map(withoutHeight);
