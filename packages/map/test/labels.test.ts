import { expect, it } from 'vitest';
import { inYear, readIndex } from '../src/data.ts';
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
  expect(inYear(territories, 1850).map(({ slug, realm }) => [slug, realm])).toEqual([
    ['france', null],
    ['france-proper', 'France'],
    ['algeria', 'France'],
  ]);
  expect(inYear(territories, 1851)).toHaveLength(2);
});

it('keeps the name and the card of a region that is called like its state', () => {
  const [state, region] = readIndex({
    entities: [
      ['portugal', 'Portugal'],
      ['county-of-portugal', 'Portugal'],
    ],
    territories: [
      [1, 1000, 1100, 0, -1, 0, 90_000, -8, 39, 0.01],
      [2, 1000, 1100, 1, 0, 0, 20_000, -8, 41, 0.005, 1],
    ],
  });
  if (!state || !region) throw new Error('Both are there');
  expect(region).toMatchObject({ region: true, realm: 'Portugal', cardSlug: 'county-of-portugal' });
  expect(state.region).toBe(false);
  expect(toLabels([state, region])).toHaveLength(2);
});

it('writes the name of an empire once, on its core', () => {
  const labels = toLabels(territories);
  expect(labels.map((l) => [l.properties.name, l.geometry.coordinates])).toEqual([
    ['France', [2, 47]],
    ['Algeria', [3, 28]],
  ]);
});
