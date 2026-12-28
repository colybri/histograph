import { describe, expect, it } from 'vitest';
import { toCityFeatures } from '../src/cities.ts';
import { statesOf } from '../src/city-card.tsx';
import { readCities } from '../src/data.ts';

const cities = readCities([
  ['istanbul-city', 'Bizancio', 29, 41, -666, 329, 300, [330, 1922]],
  ['istanbul-city', 'Constantinopla', 29, 41, 330, 1921, 300, [330, 1922]],
  ['istanbul-city', 'Estambul', 29, 41, 1922, 2024, 300, [330, 1922]],
  ['athens-city', 'Atenas', 24, 38, -3999, 2024, 200, [1834, 2024]],
]);
const drawn = (year: number) =>
  toCityFeatures(cities, year).map(({ properties }) => [properties.name, properties.capital]);

describe('cities on the map', () => {
  it('have the name of each year, with the capitals first', () => {
    expect(drawn(-667)).toEqual([['Atenas', false]]);
    expect(drawn(100)).toEqual([
      ['Bizancio', false],
      ['Atenas', false],
    ]);
    expect(drawn(330)[0]).toEqual(['Constantinopla', true]);
    expect(drawn(2000)).toEqual([
      ['Atenas', true],
      ['Estambul', false],
    ]);
  });

  it('wait for a closer zoom when they are many', () => {
    const many = Array.from({ length: 1000 }, (_, i) => ({
      ...{
        kind: 'cities' as const,
        id: i,
        slug: `c${i}`,
        name: `C${i}`,
        point: [0, 0] as [number, number],
      },
      ...{ from: 1, to: 2, prominence: i, capital: [] },
    }));
    const features = toCityFeatures(many, 1);
    expect(features[0]?.properties).toMatchObject({ name: 'C999', zoom: 2 });
    expect(features[100]?.properties.zoom).toBe(4);
    expect(features.at(-1)?.properties.zoom).toBe(7);
  });
});

it('tells in which years a city was the capital of its state, also of the empire of that name', () => {
  const relation = (
    typeCode: 'located_in' | 'capital_of',
    slug: string,
    from: number,
    to: number,
  ) => ({
    ...{ typeCode, label: '', from, to },
    entity: { slug, name: 'Francia', kind: 'POLITY' as const },
  });
  expect(
    statesOf([
      relation('located_in', 'france-proper', 987, 1400),
      relation('capital_of', 'france', 1000, 1300),
    ]),
  ).toMatchObject([{ slug: 'france-proper', from: 987, to: 1400, capital: [[1000, 1300]] }]);
});
