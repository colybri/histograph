import type { City } from './data.ts';

/** How many cities can be seen from each zoom on. The rest wait until zoom 7. */
const FROM_ZOOM = [
  [2, 12],
  [3, 45],
  [4, 140],
  [5, 400],
  [6, 900],
] as const;

export interface CityFeature {
  type: 'Feature';
  id: number;
  geometry: { type: 'Point'; coordinates: [number, number] };
  properties: { name: string; capital: boolean; rank: number; zoom: number };
}

export const citiesInYear = (cities: readonly City[], year: number): City[] =>
  cities.filter(({ from, to }) => from <= year && to >= year);

export const isCapital = ({ capital }: Pick<City, 'capital'>, year: number): boolean =>
  capital.some(([from, to]) => from <= year && to >= year);

/** The capitals go first, and then the best known ones: those are seen from farther away. */
export function toCityFeatures(cities: readonly City[], year: number): CityFeature[] {
  return citiesInYear(cities, year)
    .map((city) => ({ city, capital: isCapital(city, year) }))
    .sort((a, b) => Number(b.capital) - Number(a.capital) || b.city.prominence - a.city.prominence)
    .map(({ city, capital }, rank) => ({
      type: 'Feature',
      id: city.id,
      geometry: { type: 'Point', coordinates: city.point },
      properties: {
        name: city.name,
        capital,
        rank,
        zoom: FROM_ZOOM.find(([, count]) => rank < count)?.[0] ?? 7,
      },
    }));
}
