import { readFile } from 'node:fs/promises';
import { expect, it } from 'vitest';
import {
  type CommonSettings,
  freshSettings,
  guessRouteKind,
  outsideBorders,
  readItems,
  readTable,
  readYear,
  toGeoJson,
} from '../src/import-rows.ts';

const COMMON: CommonSettings = {
  ...{ sourceTitle: 'Un atlas', sourceUrl: '', locator: '', precision: 'approximate' },
  ...{ negatives: 'bc', hold: true },
};
const table = (name: string, value: unknown) =>
  readTable(
    name,
    new TextEncoder().encode(typeof value === 'string' ? value : JSON.stringify(value)),
  );
const square = (x: number, size: number) => ({
  type: 'Polygon',
  coordinates: [
    [
      [x, 37],
      [x + size, 37],
      [x + size, 37 + size],
      [x, 37 + size],
      [x, 37],
    ],
  ],
});
const phase = (number: number, start_year: number, end_year: number, size: number) => ({
  type: 'Feature',
  properties: {
    ...{
      fase_id: number,
      nombre: `Fase ${number}: Una (c. 2200–2000 a. C.)`,
      start_year,
      end_year,
    },
    ...{ start_date: `${start_year}-01-01`, descripcion: 'Junto a la costa.' },
  },
  geometry: square(-3, size),
});
const phases = table('territorios.geojson', {
  type: 'FeatureCollection',
  features: [phase(1, -2200, -2000, 1), phase(2, -1950, -1800, 2), phase(3, -1800, -1550, 3)],
});
const site = (nombre: string, x: number) => ({
  type: 'Feature',
  properties: { nombre, municipio: 'Antas', start_year: -2200, end_year: -1550 },
  geometry: { type: 'Point', coordinates: [x, 37.5] },
});
const sites = table('yacimientos.geojson', {
  type: 'FeatureCollection',
  features: [site('Dentro', -2.5), site('Fuera al principio', -1.5)],
});

const route = (nombre: string, start_year: number, end_year: number) => ({
  type: 'Feature',
  properties: {
    ...{ nombre, start_year, end_year },
    ...{ subtipo: 'corredor_fluvial', recurso_principal: 'Cobre' },
  },
  geometry: {
    type: 'LineString',
    coordinates: [
      [-2.5, 37.2],
      [-2, 37.5],
    ],
  },
});
const routes = table('rutas.geojson', {
  type: 'FeatureCollection',
  features: [route('Corredor', -2200, -1550), route('Tardía', 100, 200)],
});

it('guesses what the files of other people have, and where each column goes', () => {
  expect(freshSettings(phases)).toMatchObject({
    content: 'stages',
    mapping: {
      ...{ fase_id: '', nombre: 'stage', start_year: 'from', end_year: 'to' },
      ...{ start_date: '', descripcion: 'stageDescription' },
    },
  });
  expect(freshSettings(sites)).toMatchObject({
    content: 'sites',
    mapping: { nombre: 'name', municipio: 'note' },
  });
  expect(freshSettings(routes)).toMatchObject({
    content: 'routes',
    mapping: { subtipo: 'kind', recurso_principal: 'resource', nombre: 'name' },
  });
  const mixed = { type: 'FeatureCollection', features: [route('Vía', 1, 2), site('Aldea', 1)] };
  expect(freshSettings(table('mezcla.geojson', mixed)).content).toBeNull();
});

it('chains the stages of a state, and says what does not fit', () => {
  const settings = freshSettings(phases);
  settings.state.name = 'El Argar';
  settings.isCulture = true;
  const files = [
    { table: phases, settings },
    { table: sites, settings: freshSettings(sites) },
  ];
  const { items, problems, gaps } = readItems(files, COMMON);
  expect(problems).toEqual([]);
  expect(gaps).toEqual([{ title: 'El Argar', from: -1998, to: -1950 }]);
  expect(items.slice(0, 3)).toMatchObject([
    // Its borders last until the next ones, and its stage does not.
    { kind: 'culture', stage: 'Fase 1: Una', from: -2199, to: -1950, stageTo: -1999 },
    // The year that two of them share is of the second one.
    { from: -1949, to: -1800, stageTo: -1800 },
    { from: -1799, to: -1549 },
  ]);
  expect(outsideBorders(items).map(({ title }) => title)).toEqual(['Fuera al principio']);
  expect(readItems(files, { ...COMMON, hold: false }).items[0]).toMatchObject({ to: -1999 });

  const { features } = JSON.parse(toGeoJson(items));
  expect(features[0].properties).toMatchObject({
    ...{ kind: 'culture', name: 'El Argar', englishName: 'El Argar', precision: 'approximate' },
    ...{ from: '2200 BC', to: '1951 BC', stageTo: '2000 BC', sourceTitle: 'Un atlas' },
  });
  expect(features[3].properties).toMatchObject({ kind: 'site', since: 'occupied', note: 'Antas' });
});

it('gives the routes the states of the same files, in the years that they share', () => {
  const settings = freshSettings(phases);
  settings.state.name = 'El Argar';
  const read = (changes: object) =>
    readItems(
      [
        { table: routes, settings: { ...freshSettings(routes), ...changes } },
        { table: phases, settings },
      ],
      COMMON,
    );
  const { items, problems } = read({});
  expect(problems).toMatchObject([{ row: 2, field: 'states', trouble: 'missing' }]);
  expect(items.filter(({ kind }) => kind === 'route')).toMatchObject([
    { title: 'Corredor', values: { kind: 'road', states: 'El Argar', resource: 'Cobre' } },
  ]);
  const { features } = JSON.parse(toGeoJson(items));
  expect(features[0].properties).toMatchObject({ kind: 'road', from: '2200 BC' });

  const more = read({ states: [{ slug: 'rome', name: 'Roma' }] });
  expect(more.problems).toEqual([]);
  expect(more.items.map(({ values }) => values.states).slice(0, 2)).toEqual([
    'El Argar|rome',
    'rome',
  ]);
  // The words of the files of others say more than their kind.
  for (const [word, kind] of [
    ['Ruta comercial', 'trade'],
    ['Cañada', 'trade'],
    ['Éxodo', 'migration'],
    ['peregrinación', 'cultural'],
    ['Exploración', 'exploration'],
    ['Línea de abastecimiento', 'military'],
    ['Río navegable', 'river'],
    ['ferrocarril', 'road'],
    ['cultural', 'cultural'],
  ]) {
    expect(guessRouteKind(word as string)).toBe(kind);
  }
  // A river can be of nobody.
  const rivers = read({ ownStates: false, routeKinds: { corredor_fluvial: 'river' } });
  expect(rivers.problems).toEqual([]);
});

it('says what has to be corrected', () => {
  const rows = [
    'nombre;inicio;fin;lat;lon',
    'Bien;500 a. C.;100;36,5;-6,3',
    ';500 a. C.;100;36,5;-6,3',
    'Sin año;pronto;100;36,5;-6,3',
    'Al revés;200;100;36,5;-6,3',
    'En metros;1;100;4040000;250000',
    'Antes del mapa;9000 a. C.;100;36,5;-6,3',
  ];
  const file = table('ciudades.csv', rows.join('\r\n'));
  const { items, problems } = readItems([{ table: file, settings: freshSettings(file) }], COMMON);
  expect(items).toMatchObject([
    { title: 'Bien', from: -499, geometry: { coordinates: [-6.3, 36.5] } },
  ]);
  expect(problems.map(({ row, field, trouble }) => [row, field, trouble])).toEqual([
    [3, 'name', 'missing'],
    [4, 'from', 'notAYear'],
    [5, 'to', 'yearsOrder'],
    [6, null, 'notDegrees'],
    [7, 'from', 'outOfMap'],
  ]);
  const settings = freshSettings(phases);
  settings.state.name = 'El Argar';
  const twice = { type: 'FeatureCollection', features: [phase(1, 1, 50, 1), phase(2, 40, 90, 1)] };
  const overlapping = readItems([{ table: table('a', twice), settings }], COMMON);
  expect(overlapping.problems).toMatchObject([{ row: 2, trouble: 'overlap' }]);
});

it.each([
  ['117', 117],
  ['500 a. C.', -499],
  ['c. 500 BC', -499],
  ['-2200', -2199],
  ['−2200', -2199],
  ['-2200-01-01', -2199],
  ['0', null],
  ['', null],
  ['siglo II', null],
])('reads the year %s', (text, year) => {
  expect(readYear(text, 'bc')).toBe(year);
});
it('can count with a year 0', () => {
  expect(readYear('0', 'astronomical')).toBe(0);
  expect(readYear('-2200', 'astronomical')).toBe(-2200);
});

it.each([
  ['etapas.geojson', 'stages', 2],
  ['estados.geojson', 'states', 1],
  ['regiones.geojson', 'regions', 1],
  ['ciudades.csv', 'cities', 2],
  ['yacimientos.geojson', 'sites', 2],
  ['rutas.geojson', 'routes', 2],
  ['relaciones.csv', 'relations', 2],
])('has nothing to correct in the example %s', async (name, content, total) => {
  const file = readTable(
    name,
    await readFile(new URL(`../public/ejemplos/${name}`, import.meta.url)),
  );
  const settings = freshSettings(file);
  expect(settings.content).toBe(content);
  settings.state.name = 'Un estado';
  const { items, problems } = readItems([{ table: file, settings }], COMMON);
  expect(problems).toEqual([]);
  expect(items).toHaveLength(total);
});
