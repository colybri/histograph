import { readFile } from 'node:fs/promises';
import { expect, it } from 'vitest';
import { MAX_ROWS, readBatchFile } from '../src/batch-file.ts';

const bytes = (text: string) => new TextEncoder().encode(text);
const csv = (...lines: string[]) => readBatchFile('csv', bytes(lines.join('\n')));
const HEADER = 'name,englishName,from,to,latitude,longitude,since,sourceTitle';
const ROW = 'Gadir,Gades,800 BC,100,36.53,-6.3,founded,An atlas';
const problems = ({ errors }: ReturnType<typeof readBatchFile>) =>
  errors.map(({ row, column, problem }) => [row, column, problem]);

it.each([
  ['ciudades.csv', 'csv', ['city', 'city']],
  ['relaciones.csv', 'csv', ['relation', 'relation']],
  ['estados.geojson', 'geojson', ['state']],
] as const)('reads the example %s of the panel', async (name, format, kinds) => {
  const file = new URL(`../../admin/public/ejemplos/${name}`, import.meta.url);
  const { changes, errors } = readBatchFile(format, await readFile(file));
  expect(errors).toEqual([]);
  expect(changes.map(({ kind }) => kind)).toEqual(kinds);
});

it('reads what a spreadsheet in Spanish saves', () => {
  const text = [
    'name;englishName;from;to;latitude;longitude;since;sourceTitle;note',
    'Cádiz;Cadiz;800 a. C.;100 d. C.;36,53;-6,3;Founded;Un atlas;"Una; dos"',
    ';;;;;;;;',
    'Málaga;Malaga;700 a.C.;100;36,72;-4,42;founded;Un atlas;',
  ].join('\r\n');
  const latin = Uint8Array.from(text, (letter) => letter.charCodeAt(0));
  for (const content of [latin, bytes(`\uFEFF${text}`)]) {
    const { changes, errors } = readBatchFile('csv', content);
    expect(errors).toEqual([]);
    expect(changes).toMatchObject([
      {
        row: 2,
        input: {
          newCity: { name: 'Cádiz' },
          ...{ from: -799, to: 100, latitude: 36.53, longitude: -6.3, note: 'Una; dos' },
        },
      },
      // The empty row counts, as in the spreadsheet.
      { row: 4, input: { newCity: { name: 'Málaga' }, from: -699 } },
    ]);
  }
});

it('says what is wrong in each row', () => {
  const change = (from: string, to: string) => ROW.replace(from, to);
  const file = csv(
    HEADER,
    ROW,
    change('800 BC', '-800'),
    change('800 BC', '0'),
    change('800 BC', '200'),
    change('36.53', '91'),
    change('36.53', ''),
    change('founded', 'built'),
    change('An atlas', ''),
    change('Gadir', ''),
  );
  expect(file.changes).toHaveLength(1);
  expect(problems(file)).toEqual([
    [3, 'from', 'not_a_year'],
    [4, 'from', 'not_a_year'],
    [5, 'to', 'years_order'],
    [6, 'latitude', 'not_a_number'],
    [7, 'latitude', 'missing'],
    [8, 'since', 'not_an_option'],
    [9, 'sourceTitle', 'missing'],
    [10, 'slug', 'slug_or_name'],
  ]);
});

it('says what is wrong with a whole file', () => {
  expect(problems(csv(HEADER))).toEqual([[null, null, 'empty']]);
  expect(problems(csv(''))).toEqual([[null, null, 'empty']]);
  expect(problems(csv(`${HEADER},notes`, ROW))).toEqual([[null, 'notes', 'unknown_column']]);
  expect(problems(csv(HEADER, 'a"b,"c'))).toEqual([[null, null, 'not_readable']]);
  const many = Array.from({ length: MAX_ROWS + 1 }, () => ROW);
  expect(problems(csv(HEADER, ...many))).toEqual([[null, null, 'too_many']]);
  for (const text of ['{', '[]', 'null', '{"type":"Feature"}']) {
    expect(problems(readBatchFile('geojson', bytes(text)))).toEqual([[null, null, 'not_readable']]);
  }
});

it('reads the shapes that geographic programs save', () => {
  const properties = {
    ...{ fid: 7, slug: 'rome', from: 1, to: '14 AD', precision: 'moderate' },
    ...{ since: 'recorded', sourceTitle: 'An atlas', note: null },
  };
  const ring = [
    [0, 0, 5],
    [1, 0, 5],
    [1, 1, 5],
    [0, 0, 5],
  ];
  const flat = ring.map((point) => point.slice(0, 2));
  const features = [
    { type: 'Polygon', coordinates: [ring] },
    { type: 'MultiPolygon', coordinates: [[ring]] },
    { type: 'Point', coordinates: [12.5, 41.9, 20] },
    { type: 'MultiPoint', coordinates: ring },
    null,
  ].map((geometry) => ({ type: 'Feature', properties, geometry }));
  const file = readBatchFile(
    'geojson',
    bytes(JSON.stringify({ type: 'FeatureCollection', features })),
  );
  expect(file.changes).toMatchObject([
    { kind: 'state', input: { slug: 'rome', borders: { coordinates: [[flat]] } } },
    { kind: 'state', input: { borders: { coordinates: [[flat]] } } },
    { kind: 'city', input: { longitude: 12.5, latitude: 41.9 } },
  ]);
  expect(problems(file)).toEqual([
    [4, null, 'wrong_shape'],
    [5, 'longitude', 'missing'],
  ]);
});

it('reads what is new, with its kind and its stage', () => {
  const read = (properties: object) =>
    readBatchFile(
      'geojson',
      bytes(
        JSON.stringify({
          type: 'FeatureCollection',
          features: [
            {
              properties: {
                ...{ from: 1, to: 9, precision: 'legal', sourceTitle: 'An atlas' },
                ...properties,
              },
              geometry: { type: 'Polygon', coordinates: [] },
            },
          ],
        }),
      ),
    );
  const names = { name: 'Bética', englishName: 'Baetica' };
  expect(read({ ...names, kind: 'region' }).changes).toMatchObject([
    { input: { newState: { isRegion: true, isCulture: false } }, stage: null },
  ]);
  const stage = { stage: 'Alto Imperio', stageEnglishName: 'Early Empire', stageTo: '5' };
  expect(read({ ...names, ...stage }).changes).toMatchObject([
    { stage: { name: 'Alto Imperio', from: 1, to: 5 } },
  ]);
  expect(problems(read({ ...names, kind: 'site' }))).toEqual([[1, 'kind', 'not_an_option']]);
  expect(problems(read({ slug: 'rome', description: 'A city.' }))).toEqual([
    [1, 'description', 'only_new'],
  ]);
});

it('reads routes, with one or several legs and their states', () => {
  const [south, north] = [
    [
      [1, 1, 200],
      [2, 2, 210],
    ],
    [
      [2, 2],
      [3, 1],
    ],
  ];
  const route = (type: string, coordinates: unknown, properties: object) => ({
    properties: { ...{ from: 1, to: 9, sourceTitle: 'An atlas', name: 'Vía' }, ...properties },
    geometry: { type, coordinates },
  });
  const features = [
    route('LineString', south, {
      ...{
        kind: 'trade',
        states: 'rome | Bética',
        participants: 'Los fenicios',
        resource: 'Sal | Oro',
      },
      ...{ causes: 'War|climatic' },
      ...{ subtype: 'Caravanera', otherKinds: 'cultural|Road', medium: 'sea' },
      ...{ certainty: 'supposed', direction: 'both', importance: '3' },
    }),
    route('MultiLineString', [south, north], { kind: 'river' }),
    route('LineString', south, { kind: 'path' }),
    route('LineString', south, { kind: 'road', slug: 'appian-way' }),
  ];
  const file = readBatchFile(
    'geojson',
    bytes(JSON.stringify({ type: 'FeatureCollection', features })),
  );
  const flat = [
    [1, 1],
    [2, 2],
  ];
  expect(file.changes).toMatchObject([
    {
      kind: 'route',
      input: {
        ...{ subtype: 'Caravanera', otherKinds: ['cultural', 'road'] },
        ...{
          kind: 'trade',
          ...{ goods: [{ name: 'Sal' }, { name: 'Oro' }], causes: ['war', 'climatic'] },
          states: [{ slug: 'rome' }, { slug: 'Bética' }, { name: 'Los fenicios' }],
        },
        legs: [{ line: { type: 'LineString', coordinates: flat } }],
      },
    },
    { input: { kind: 'river', states: [], legs: [{ line: { coordinates: flat } }, {}] } },
  ]);
  expect(problems(file)).toEqual([
    [3, 'kind', 'not_an_option'],
    [4, 'slug', 'only_new'],
  ]);
});
