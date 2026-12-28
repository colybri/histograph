import { expect, it } from 'vitest';
import { readIndex, territoriesIn } from '../src/data.ts';
import { toLabels } from '../src/labels.ts';

const territories = readIndex({
  entities: [
    ['france', 'France'],
    ['france-proper', 'France'],
    ['algeria', 'Algeria'],
  ],
  territories: [
    [1, 1830, 1900, 0, -1, 1, 3_000_000, 3, 28, 0.02],
    [2, 1830, 1900, 1, 0, 0, 540_000, 2, 47, 0.01],
    [3, 1830, 1850, 2, 0, 0, 2_400_000, 3, 28, 0.02],
  ],
});

it('reads the territories of a year, each with its realm', () => {
  expect(territoriesIn(territories, 1850).map(({ slug, realm }) => [slug, realm])).toEqual([
    ['france', null],
    ['france-proper', 'France'],
    ['algeria', 'France'],
  ]);
  expect(territoriesIn(territories, 1851)).toHaveLength(2);
});

it('keeps the name and the card of a region that is called like its state', () => {
  const [state, region] = territoriesIn(
    readIndex({
      entities: [
        ['portugal', 'Portugal'],
        ['county-of-portugal', 'Portugal'],
      ],
      territories: [
        [1, 1000, 1100, 0, -1, 0, 90_000, -8, 39, 0.01],
        [2, 1000, 1100, 1, 0, 0, 20_000, -8, 41, 0.005, 1],
      ],
    }),
    1050,
  );
  if (!state || !region) throw new Error('Both are there');
  expect(region).toMatchObject({ region: true, realm: 'Portugal', cardSlug: 'county-of-portugal' });
  expect(state.region).toBe(false);
  expect(toLabels([state, region])).toHaveLength(2);
});

it('writes the name of an empire once, on its core', () => {
  const labels = toLabels(territoriesIn(territories, 1850));
  expect(labels.map((l) => [l.properties.name, l.geometry.coordinates])).toEqual([
    ['France', [2, 47]],
    ['Algeria', [3, 28]],
  ]);
});

it('writes it once also when its core is a region, and leads from it to the empire', () => {
  const [empire, core] = territoriesIn(
    readIndex({
      entities: [
        ['france', 'France'],
        ['france-proper', 'France'],
      ],
      territories: [
        [1, 1830, 1900, 0, -1, 1, 3_000_000, 3, 28, 0.02],
        [2, 1830, 1900, 1, 0, 0, 540_000, 2, 47, 0.01, 1],
      ],
    }),
    1850,
  );
  if (!empire || !core) throw new Error('Both are there');
  expect(core).toMatchObject({ region: true, realmSlug: 'france', cardSlug: 'france' });
  const labels = toLabels([empire, core], ({ slug }) => slug === 'france');
  expect(labels).toMatchObject([
    { geometry: { coordinates: [2, 47] }, properties: { name: 'France', dim: true } },
  ]);
});

it('names a realm as it was called each year', () => {
  const france = readIndex({
    entities: [
      ['france', 'Second Republic'],
      ['algeria', 'Algeria'],
      ['france', 'Second Empire'],
    ],
    territories: [
      [1, 1849, 1852, 0, -1, 1, 3_000_000, 3, 28, 0.02],
      [2, 1853, 1870, 2, -1, 1, 3_000_000, 3, 28, 0.02],
      [3, 1849, 1870, 1, 0, 0, 2_400_000, 3, 28, 0.02],
    ],
  });
  const names = (year: number) =>
    territoriesIn(france, year).map(({ name, realm }) => [name, realm]);
  expect(names(1850)).toEqual([
    ['Second Republic', null],
    ['Algeria', 'Second Republic'],
  ]);
  expect(names(1860)).toEqual([
    ['Second Empire', null],
    ['Algeria', 'Second Empire'],
  ]);
});
