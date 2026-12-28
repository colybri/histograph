import { expect, it } from 'vitest';
import { toIndex } from '../src/tiles/territories.ts';

const row = { region: false, composed: false, area: 1, longitude: 2, latitude: 3, radius: 0.1 };

it('keeps each name of a state that changes it in the middle of an epoch', () => {
  const { entities, territories } = toIndex([
    { ...row, id: 1, from: 1849, to: 1852, slug: 'france', name: 'Republic', realm: null },
    { ...row, id: 2, from: 1853, to: 1870, slug: 'france', name: 'Empire', realm: null },
    { ...row, id: 3, from: 1849, to: 1870, slug: 'algeria', name: 'Algeria', realm: 'france' },
    { ...row, id: 4, from: 1871, to: 1872, slug: 'france', name: 'Republic', realm: null },
    { ...row, id: 5, from: 1849, to: 1870, slug: 'lost', name: 'Lost', realm: 'not-here' },
  ]);
  const read = territories.map(([id, , , entity, realm]) => [
    ...[id, entities[entity]?.[1], entities[realm]?.[0]],
  ]);
  expect(read).toEqual([
    [1, 'Republic', undefined],
    [2, 'Empire', undefined],
    [3, 'Algeria', 'france'],
    [4, 'Republic', undefined],
    [5, 'Lost', undefined],
  ]);
});
