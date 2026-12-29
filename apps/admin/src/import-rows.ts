import { FIRST_YEAR, toAstronomicalYear, toHistoricalYear } from '@histograph/domain';
import { parse } from 'csv-parse/browser/esm/sync';

/** The names that the API gives to the columns of a file. */
export const FIELDS = [
  ...['kind', 'slug', 'name', 'englishName', 'wikidataId', 'description', 'from', 'to'],
  ...['stage', 'stageEnglishName', 'stageDescription', 'latitude', 'longitude', 'since'],
  ...['precision', 'type', 'object', 'holds', 'states', 'participants', 'resource', 'causes'],
  ...['subtype', 'otherKinds', 'medium', 'certainty', 'direction', 'importance'],
  ...['sourceTitle', 'sourceUrl', 'locator', 'note'],
] as const;
export type Field = (typeof FIELDS)[number];

/** What the rows of a file are. */
export type Content = 'stages' | 'states' | 'regions' | 'cities' | 'sites' | 'routes' | 'relations';

const SOURCE = ['precision', 'sourceTitle', 'sourceUrl', 'locator', 'note'] as const;
const NEW = ['name', 'englishName', 'slug', 'wikidataId', 'description'] as const;
const STAGE = ['stage', 'stageEnglishName', 'stageDescription'] as const;
const PLACE = ['kind', ...NEW, 'from', 'to', 'since', 'latitude', 'longitude'] as const;
const [, ...CITED] = SOURCE;
export const FIELDS_OF: Record<Content, readonly Field[]> = {
  stages: [...STAGE, 'from', 'to', ...SOURCE],
  states: ['kind', ...NEW, 'from', 'to', ...STAGE, ...SOURCE],
  regions: ['kind', ...NEW, 'from', 'to', ...SOURCE],
  cities: [...PLACE, ...CITED],
  sites: [...PLACE, ...CITED],
  routes: [
    ...([
      'kind',
      'name',
      'englishName',
      'description',
      'subtype',
      'otherKinds',
      'resource',
      'causes',
      'from',
      'to',
      'states',
      'participants',
      'medium',
      'certainty',
      'direction',
      'importance',
    ] as const),
    ...CITED,
  ],
  relations: ['type', 'slug', 'object', 'from', 'to', 'holds', ...CITED],
};

/** Longitude and latitude, in degrees. */
type Point = number[];
export type Geometry =
  | { type: 'Point'; coordinates: Point }
  | { type: 'Polygon'; coordinates: Point[][] }
  | { type: 'MultiPolygon'; coordinates: Point[][][] }
  | { type: 'LineString'; coordinates: Point[] }
  | { type: 'MultiLineString'; coordinates: Point[][] };
interface Row {
  /** As a spreadsheet counts them, or the number of the feature. */
  row: number;
  values: Record<string, string>;
  geometry: { type: string; coordinates: unknown } | null;
}
export interface Table {
  name: string;
  columns: string[];
  rows: Row[];
}
export class UnreadableFile extends Error {}

export function readTable(name: string, content: Uint8Array): Table {
  const text = decode(content).replace(/^\uFEFF/, '');
  const rows = /^\s*[{[]/.test(text) ? readGeoJson(text) : readCsv(text);
  if (!rows.length) throw new UnreadableFile('It has no rows');
  const columns = [...new Set(rows.flatMap(({ values }) => Object.keys(values)))];
  return { name, columns, rows };
}

/** Spreadsheets on Windows still save CSV files in its old encoding. */
function decode(content: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(content);
  } catch {
    return new TextDecoder('windows-1252').decode(content);
  }
}

function readGeoJson(text: string): Row[] {
  let file: { type?: unknown; features?: unknown; geometry?: unknown };
  try {
    file = JSON.parse(text);
  } catch {
    throw new UnreadableFile('It is not JSON');
  }
  const features = file.type === 'Feature' ? [file] : file.features;
  if (!Array.isArray(features)) throw new UnreadableFile('It is not a GeoJSON');
  return features.map((feature, index) => ({
    row: index + 1,
    values: Object.fromEntries(
      Object.entries((feature?.properties ?? {}) as object).map(([column, value]) => [
        column,
        value === null ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value),
      ]),
    ),
    geometry: feature?.geometry ?? null,
  }));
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
  } catch {
    throw new UnreadableFile('It is not a CSV');
  }
  const [columns = [], ...rows] = records;
  return rows.flatMap((record, index) =>
    record.some((value) => value.trim())
      ? [
          {
            // The first row is the header.
            row: index + 2,
            values: Object.fromEntries(
              columns.flatMap((column, i) =>
                column.trim() ? [[column.trim(), record[i] ?? '']] : [],
              ),
            ),
            geometry: null,
          },
        ]
      : [],
  );
}

/** Without capitals, accents, spaces or dashes. */
const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[^\p{Letter}\p{Number}]/gu, '')
    .toLowerCase();

/** How other people call each field, already plain. */
const ALSO: Partial<Record<Field, string[]>> = {
  name: ['nombre', 'nombrees', 'namees', 'titulo', 'title', 'label'],
  englishName: ['nameen', 'nombreen', 'nombreingles', 'nombreeningles'],
  wikidataId: ['wikidata', 'qid'],
  description: ['descripcion', 'desc'],
  from: ['startyear', 'yearstart', 'start', 'begin', 'inicio', 'anoinicio', 'desde', 'startdate'],
  to: ['endyear', 'yearend', 'end', 'fin', 'final', 'anofin', 'hasta', 'enddate'],
  latitude: ['lat', 'latitud', 'y'],
  longitude: ['lon', 'lng', 'long', 'longitud', 'x'],
  stage: ['etapa', 'fase', 'periodo', 'phase', 'period'],
  type: ['tipo', 'relacion'],
  sourceTitle: ['fuente', 'source', 'referencia', 'bibliografia'],
  sourceUrl: ['url', 'enlace', 'link'],
  locator: ['pagina', 'page'],
  resource: ['recurso', 'recursoprincipal', 'recursos', 'mercancia', 'producto', 'goods'],
  states: ['estado', 'estados', 'state'],
  causes: ['causas', 'causa', 'motivo', 'motivos'],
  participants: ['participantes', 'pueblo', 'pueblos', 'persona', 'personas', 'people'],
  note: ['nota', 'notas', 'notes', 'comentarios', 'municipio'],
};
/** What kind of route each one is. Other things say it of other things. */
const KIND_OF_ROUTE = ['tipo', 'subtipo', 'clase', 'type', 'subtype', 'class'];
/** The ones that can come from several columns. */
const LONG: readonly Field[] = ['description', 'stageDescription', 'note'];

/** Which field each column goes to. Nothing if it is not imported. */
export type Mapping = Record<string, Field | ''>;

/** What each column seems to be, for someone to correct it. */
export function guessMapping({ columns }: Table, content: Content): Mapping {
  const fields = FIELDS_OF[content];
  const taken = new Set<Field>();
  const mapping: Mapping = Object.fromEntries(columns.map((column) => [column, '']));
  const assign = (column: string, field: Field | undefined) => {
    if (!field || mapping[column] || !fields.includes(field)) return;
    if (taken.has(field) && field !== 'note') return;
    taken.add(field);
    mapping[column] = field;
  };
  // The names of the API are never something else.
  for (const column of columns) {
    assign(
      column,
      FIELDS.find((field) => plain(field) === plain(column)),
    );
  }
  for (const column of columns) {
    const found =
      content === 'routes' && KIND_OF_ROUTE.includes(plain(column))
        ? 'kind'
        : FIELDS.find((field) => ALSO[field]?.includes(plain(column)));
    // What the file says of each row is about the stage, and not about the whole state.
    const ofStage = {
      name: 'stage',
      englishName: 'stageEnglishName',
      description: 'stageDescription',
    };
    assign(
      column,
      content === 'stages' && found && found in ofStage
        ? (ofStage[found as keyof typeof ofStage] as Field)
        : found,
    );
  }
  return mapping;
}

const LAND = ['Polygon', 'MultiPolygon'];
const LINES = ['LineString', 'MultiLineString'];
/** Whether it is the borders of something. */
export const isLand = (geometry: Geometry | null) => LAND.includes(geometry?.type ?? '');

export const ROUTE_KINDS = [
  ...(['trade', 'military', 'exploration', 'migration', 'cultural', 'road', 'river'] as const),
];
export type RouteKind = (typeof ROUTE_KINDS)[number];
const MEANINGS: [RouteKind, RegExp][] = [
  ['trade', /comerc|trade|miner|mining|trashum|canada/],
  ['migration', /migra|exodo|deporta|esclav|slave/],
  ['cultural', /peregrin|pilgrim|relig|cultur/],
  ['exploration', /explor|descubr|discover/],
  ['military', /milit|abastec|supply/],
];
/** What the word of a file seems to mean, for someone to correct it. */
export function guessRouteKind(word: string): RouteKind {
  const own = ROUTE_KINDS.find((kind) => kind === word.toLowerCase());
  if (own) return own;
  if (/^(r[ií]o|river)/i.test(word)) return 'river';
  const seems = MEANINGS.find(([, meaning]) => meaning.test(plain(word)));
  return seems ? seems[0] : 'road';
}
const PHASE = /^(fase|etapa|per[ií]odo|phase|stage|period)\b/i;

/** What a file seems to have. Null for what the panel cannot import, such as a mix of shapes. */
export function guessContent({ name, columns, rows }: Table): Content | null {
  const types = new Set(rows.map(({ geometry }) => geometry?.type ?? null));
  const has = (...wanted: string[]) =>
    wanted.every((one) => columns.some((column) => plain(column) === one));
  if ([...types].every((type) => type !== null && LAND.includes(type))) {
    const names = guessMapping({ name, columns, rows }, 'states');
    const column = columns.find((one) => names[one] === 'name');
    const isPhases =
      column !== undefined &&
      !has('stage') &&
      rows.every(({ values }) => PHASE.test(values[column] ?? ''));
    const isNamed = column !== undefined || Object.values(names).includes('slug');
    if (isPhases || (has('stage') && !isNamed)) return 'stages';
    return rows.every(({ values }) => values.kind === 'region') ? 'regions' : 'states';
  }
  if ([...types].every((type) => type !== null && LINES.includes(type))) return 'routes';
  if (![...types].every((type) => type === null || type === 'Point')) return null;
  if (types.has(null) && has('type', 'object')) return 'relations';
  const isSite =
    /yacim|site|arqueo|excav/i.test([name, ...columns].join(' ')) ||
    rows.every(({ values }) => values.kind === 'site');
  return isSite ? 'sites' : 'cities';
}

/** What negative years mean: -2200 as 2200 BC, or as 2201 BC if the file has a year 0. */
export type Negatives = 'bc' | 'astronomical';

/** Reads 117, "500 a. C.", "500 BC", -500 or a date that starts with one of them. */
export function readYear(text: string, negatives: Negatives): number | null {
  const trimmed = text.trim().replace(/^[−–]/, '-');
  const written = trimmed.match(
    /^(?:c\.?\s*|ca\.?\s*)?(\d{1,4})\s*(BCE?|AD|CE|[ad]\.?\s*(?:de\s+)?C\.?)$/i,
  );
  if (written) {
    const year = Number(written[1]);
    const era = /^(b|a\.?\s*(de\s+)?c)/i.test(written[2] ?? '') ? 'BC' : 'AD';
    return year ? toAstronomicalYear({ year, era }) : null;
  }
  const [, digits] = trimmed.match(/^(-?\d{1,6})(?:\.0+)?(?:-\d{2}-\d{2}(?:T.*)?)?$/) ?? [];
  if (digits === undefined) return null;
  const year = Number(digits);
  if (negatives === 'astronomical' || year > 0) return year;
  return year < 0 ? toAstronomicalYear({ year: -year, era: 'BC' }) : null;
}

/** As the API reads them. */
const writeYear = (astronomical: number) => {
  const { year, era } = toHistoricalYear(astronomical);
  return era === 'BC' ? `${year} BC` : String(year);
};

/** What is the same for all the rows of a file. */
export interface FileSettings {
  content: Content | null;
  mapping: Mapping;
  /** Only for the stages of one state: which one, or its names if it is new. */
  state: {
    slug: string;
    title: string;
    name: string;
    englishName: string;
    description: string;
  };
  isCulture: boolean;
  /** What is known of the first year of the places, if no column says it. */
  since: string;
  /** Takes the years in brackets from the end of the names of the stages. */
  shorten: boolean;
  /** Only for the routes: what each word of their column means, or the empty one without it. */
  routeKinds: Record<string, RouteKind>;
  /** Whether they belong to the states of these files, in the years that they share. */
  ownStates: boolean;
  /** Others that are already on the map. */
  states: { slug: string; name: string }[];
}
export interface ImportFile {
  key: number;
  table: Table;
  settings: FileSettings;
}
/** What is the same for all the files. */
export interface CommonSettings {
  sourceTitle: string;
  sourceUrl: string;
  locator: string;
  precision: string;
  negatives: Negatives;
  /** Keeps the borders of a state until the next ones. */
  hold: boolean;
}
export const freshSettings = (table: Table, content = guessContent(table)): FileSettings => ({
  content,
  mapping: content ? guessMapping(table, content) : {},
  state: { slug: '', title: '', name: '', englishName: '', description: '' },
  isCulture: false,
  since: 'occupied',
  shorten: true,
  ...{ routeKinds: {}, ownStates: true, states: [] },
});

export type Kind = 'state' | 'culture' | 'region' | 'city' | 'site' | 'route' | 'relation';
/** A row that can be imported. */
export interface Item {
  file: string;
  row: number;
  kind: Kind;
  /** The same for all the borders of a state. */
  key: string;
  title: string;
  stage: string;
  from: number;
  to: number;
  /** Where its stage ends, if its borders last longer. */
  stageTo: number;
  geometry: Geometry | null;
  /** With the names of the API. */
  values: Partial<Record<Field, string>>;
}
export type Trouble =
  'missing' | 'notAYear' | 'yearsOrder' | 'outOfMap' | 'notDegrees' | 'wrongShape' | 'overlap';
/** Something that has to be corrected before saving. */
export interface Problem {
  file: string;
  row: number | null;
  field: Field | null;
  trouble: Trouble;
}

const YEARS_IN_BRACKETS = /\s*\([^()]*\d[^()]*\)\s*$/;
export const hasYearsInBrackets = (text: string) => YEARS_IN_BRACKETS.test(text);

class Wrong extends Error {
  readonly trouble: Trouble;
  readonly field: Field | null;
  constructor(trouble: Trouble, field: Field | null = null) {
    super(trouble);
    this.trouble = trouble;
    this.field = field;
  }
}

/** All that the files bring, and what has to be corrected in them. */
export function readItems(
  files: readonly { table: Table; settings: FileSettings }[],
  common: CommonSettings,
): { items: Item[]; problems: Problem[]; gaps: Gap[] } {
  const items: Item[] = [];
  const problems: Problem[] = [];
  for (const { table, settings } of files) {
    if (!settings.content) continue;
    for (const row of table.rows) {
      try {
        items.push(readItem(table, row, settings, settings.content, common));
      } catch (error) {
        if (!(error instanceof Wrong)) throw error;
        const { trouble, field } = error;
        problems.push({ file: table.name, row: row.row, field, trouble });
      }
    }
  }
  const gaps = chain(items, common.hold, problems);
  for (const { table, settings } of files) {
    if (settings.content === 'routes') addStates(items, table.name, settings, problems);
  }
  const wrong = new Set(problems.map(({ file, row }) => `${file} ${row}`));
  return {
    // A route without its states cannot be saved.
    items: items.filter(({ kind, file, row }) => kind !== 'route' || !wrong.has(`${file} ${row}`)),
    ...{ problems, gaps },
  };
}

/** The states of the routes that do not say who took part in them. */
function addStates(
  items: readonly Item[],
  file: string,
  { ownStates, states }: FileSettings,
  problems: Problem[],
) {
  const lands = ownStates
    ? items.filter(({ kind, geometry }) => kind !== 'region' && isLand(geometry))
    : [];
  for (const item of items) {
    if (item.kind !== 'route' || item.file !== file || item.values.states) continue;
    // The one of a people can have crossed those states without being theirs.
    if (item.values.participants) continue;
    const then = lands.filter(({ from, to }) => from <= item.to && to >= item.from);
    const all = new Set([
      ...then.map(({ values }) => values.slug ?? values.name ?? ''),
      ...states.map(({ slug }) => slug),
    ]);
    if (all.size) item.values.states = [...all].join('|');
    else if (item.values.kind !== 'river') {
      problems.push({ ...{ file, row: item.row }, field: 'states', trouble: 'missing' });
    }
  }
}

function readItem(
  table: Table,
  { row, values: written, geometry }: Row,
  settings: FileSettings,
  content: Content,
  common: CommonSettings,
): Item {
  const values: Item['values'] = {};
  for (const column of table.columns) {
    const field = settings.mapping[column];
    const value = written[column]?.trim();
    if (!field || !value) continue;
    if (!values[field]) values[field] = value;
    else if (LONG.includes(field)) values[field] += `. ${value}`;
  }
  const hasBorders = content === 'stages' || content === 'states' || content === 'regions';
  const isPlace = content === 'cities' || content === 'sites';
  const own = values.kind?.toLowerCase();
  let kind: Kind = { cities: 'city', sites: 'site', routes: 'route', relations: 'relation' }[
    content as 'cities'
  ] as Kind;
  if (hasBorders)
    kind = content === 'regions' ? 'region' : settings.isCulture ? 'culture' : 'state';
  if (own && hasBorders && ['state', 'culture', 'region'].includes(own)) kind = own as Kind;
  if (own && isPlace && ['city', 'site'].includes(own)) kind = own as Kind;

  if (content === 'stages') {
    const { slug, name, englishName, description } = settings.state;
    if (slug) values.slug = slug;
    else Object.assign(values, { name, englishName, description });
  }
  for (const field of ['sourceTitle', 'sourceUrl', 'locator'] as const) {
    values[field] ||= common[field].trim();
  }
  if (hasBorders) values.precision = (values.precision || common.precision).toLowerCase();
  if (kind === 'route') {
    const word = values.kind ?? '';
    values.kind = settings.routeKinds[word] ?? guessRouteKind(word);
  }
  if (isPlace) values.since = (values.since || settings.since).toLowerCase();
  if (values.stage) {
    if (settings.shorten) values.stage = values.stage.replace(YEARS_IN_BRACKETS, '');
    values.stageEnglishName ||= values.stage;
  }
  if (content === 'relations') {
    for (const field of ['type', 'slug', 'object'] as const) require(values, field);
  } else if (values.slug) {
    // What is on the map already has them.
    for (const field of ['name', 'englishName', 'wikidataId', 'description'] as const) {
      delete values[field];
    }
  } else {
    require(values, 'name');
    values.englishName ||= values.name ?? '';
  }

  const [from, to] = (['from', 'to'] as const).map((field) => {
    const year = readYear(require(values, field), common.negatives);
    if (year === null) throw new Wrong('notAYear', field);
    if (year < FIRST_YEAR || year > new Date().getFullYear()) throw new Wrong('outOfMap', field);
    return year;
  }) as [number, number];
  if (to < from) throw new Wrong('yearsOrder', 'to');
  require(values, 'sourceTitle');

  let shape: Geometry | null = null;
  if (hasBorders) {
    if (!geometry || !LAND.includes(geometry.type)) throw new Wrong('wrongShape');
    shape = geometry as Geometry;
  } else if (kind === 'route') {
    if (!geometry || !LINES.includes(geometry.type)) throw new Wrong('wrongShape');
    shape = geometry as Geometry;
  } else if (isPlace) {
    const point = geometry
      ? geometry.coordinates
      : [values.longitude, values.latitude].map(degrees);
    if (geometry && geometry.type !== 'Point') throw new Wrong('wrongShape');
    if (!geometry) for (const field of ['latitude', 'longitude'] as const) require(values, field);
    shape = { type: 'Point', coordinates: (point as Point).slice(0, 2) };
  }
  if (shape && !inDegrees(shape.coordinates)) throw new Wrong('notDegrees');
  const isState = content === 'stages' && values.slug;
  return {
    ...{ file: table.name, row, kind, from, to, stageTo: to, geometry: shape, values },
    key: values.slug ?? `${kind} ${values.name} ${values.englishName} ${values.wikidataId ?? ''}`,
    title: (isState ? settings.state.title : values.name) || values.slug || '',
    stage: values.stage ?? '',
  };
}

function require(values: Item['values'], field: Field): string {
  const value = values[field]?.trim();
  if (!value) throw new Wrong('missing', field);
  return value;
}

/** With a comma, as a spreadsheet in Spanish writes them. */
const degrees = (text = '') => (text.trim() ? Number(text.replace(',', '.')) : Number.NaN);

/** Whether all its points can be a longitude and a latitude. Other projections use metres. */
function inDegrees(coordinates: unknown): boolean {
  if (!Array.isArray(coordinates) || !coordinates.length) return false;
  if (typeof coordinates[0] !== 'number') return coordinates.every(inDegrees);
  const [x, y] = coordinates;
  return Math.abs(x) <= 180 && Math.abs(y) <= 90;
}

/** Years without borders between two of the same state. */
export interface Gap {
  title: string;
  from: number;
  to: number;
}

/**
 * Puts the borders of each state one after another. Two that share a year, because one ends when
 * the next one starts, stop sharing it.
 */
function chain(items: Item[], hold: boolean, problems: Problem[]): Gap[] {
  const gaps: Gap[] = [];
  const byState = Map.groupBy(
    items.filter(({ geometry }) => isLand(geometry)),
    ({ key }) => key,
  );
  for (const borders of byState.values()) {
    borders.sort((one, other) => one.from - other.from);
    borders.forEach((one, i) => {
      const next = borders[i + 1];
      if (!next) return;
      if (one.to === next.from && one.from < one.to) {
        one.to -= 1;
        one.stageTo = one.to;
      }
      if (one.to >= next.from) {
        problems.push({ file: next.file, row: next.row, field: 'from', trouble: 'overlap' });
      } else if (one.to < next.from - 1) {
        gaps.push({ title: one.title, from: one.to + 1, to: next.from - 1 });
        if (hold) one.to = next.from - 1;
      }
    });
  }
  return gaps;
}

function isInRing([x = 0, y = 0]: Point, ring: Point[]): boolean {
  let inside = false;
  ring.forEach(([x1 = 0, y1 = 0], i) => {
    const [x2 = 0, y2 = 0] = ring.at(i - 1) ?? [];
    if (y1 > y !== y2 > y && x < ((x2 - x1) * (y - y1)) / (y2 - y1) + x1) inside = !inside;
  });
  return inside;
}
function isInside(point: Point, geometry: Geometry): boolean {
  if (geometry.type !== 'Polygon' && geometry.type !== 'MultiPolygon') return false;
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  // Each ring after the first one is a hole.
  return polygons.some((rings) => rings.filter((ring) => isInRing(point, ring)).length % 2 === 1);
}

/** The new places that, in some year, are out of the borders that come with them. */
export function outsideBorders(items: readonly Item[]): Item[] {
  const lands = items.filter(({ geometry }) => isLand(geometry));
  return items.filter(({ geometry, from, to }) => {
    if (geometry?.type !== 'Point') return false;
    const then = lands.filter((land) => land.from <= to && land.to >= from);
    const has = (land: Item) => land.geometry && isInside(geometry.coordinates, land.geometry);
    // In each year it is enough that one of them has it.
    return then.some(
      (land) =>
        !has(land) &&
        !then.some((other) => has(other) && other.from <= land.from && other.to >= land.to),
    );
  });
}

/** One file with all of them, as the API reads it. */
export function toGeoJson(items: readonly Item[]): string {
  const features = items.map(({ kind, from, to, stageTo, geometry, values }) => {
    const { latitude: _latitude, longitude: _longitude, ...rest } = values;
    const properties = Object.fromEntries(
      Object.entries({
        ...rest,
        // The one of a route says which one it is.
        ...(kind !== 'route' && { kind: kind === 'relation' ? undefined : kind }),
        ...{ from: writeYear(from), to: writeYear(to) },
        ...(values.stage && { stageTo: writeYear(stageTo) }),
      }).filter(([, value]) => value),
    );
    return { type: 'Feature', properties, geometry };
  });
  return JSON.stringify({ type: 'FeatureCollection', features });
}
