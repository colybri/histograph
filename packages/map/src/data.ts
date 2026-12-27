/** Mirrors what the worker publishes in apps/worker/src/tiles. Years are astronomical. */
export interface Epoch {
  from: number;
  to: number;
  /** Null where there is no data for any of its years. */
  files: { tiles: string; index: string } | null;
}

export interface Manifest {
  base: string;
  cities: string;
  epochs: Epoch[];
  sources: { title: string; url: string; license: string; attribution: string }[];
}

/** Published apart, and it can be missing: the map also works without it. */
export interface Relief {
  tiles: string;
  maxZoom: number;
  source: { title: string; url: string; license: string; attribution: string };
}

interface EpochIndex {
  entities: [slug: string, name: string][];
  territories: [
    id: number,
    from: number,
    to: number,
    entity: number,
    realm: number,
    composed: 0 | 1,
    areaKm2: number,
    longitude: number,
    latitude: number,
    radius: number,
  ][];
}

export interface Territory {
  /** The id of its shape in the tiles of its epoch. */
  id: number;
  from: number;
  to: number;
  slug: string;
  name: string;
  /** Name of the empire that it is part of. */
  realm: string | null;
  /** Its address, or the one of the empire when it is the heart of one with the same name. */
  cardSlug: string;
  /** It is the sum of others, which the map draws instead. */
  composed: boolean;
  areaKm2: number;
  /** Where its name fits best, and the radius of the free circle there, in world widths. */
  center: [longitude: number, latitude: number];
  radius: number;
}

type CityIndex = [
  slug: string,
  name: string,
  longitude: number,
  latitude: number,
  from: number,
  to: number,
  prominence: number,
  capital: number[],
][];

/** A city while it has one name. */
export interface City {
  id: number;
  slug: string;
  name: string;
  point: [longitude: number, latitude: number];
  from: number;
  to: number;
  prominence: number;
  /** The years in which it is a capital, both included. */
  capital: [from: number, to: number][];
}

export const readCities = (index: CityIndex): City[] =>
  index.map(([slug, name, longitude, latitude, from, to, prominence, years], id) => ({
    ...{ id, slug, name, point: [longitude, latitude], from, to, prominence },
    capital: years.flatMap((year, i) => (i % 2 ? [] : [[year, years[i + 1] ?? year]])),
  }));

export function readIndex({ entities, territories }: EpochIndex): Territory[] {
  return territories.map(
    ([id, from, to, entity, realm, composed, areaKm2, longitude, latitude, radius]) => {
      const [slug, name] = entities[entity] ?? ['', ''];
      return {
        id,
        from,
        to,
        slug,
        name,
        realm: entities[realm]?.[1] ?? null,
        cardSlug: entities[realm]?.[1] === name ? (entities[realm]?.[0] ?? slug) : slug,
        composed: composed === 1,
        areaKm2,
        center: [longitude, latitude],
        radius,
      };
    },
  );
}

export const inYear = (territories: readonly Territory[], year: number): Territory[] =>
  territories.filter((t) => t.from <= year && t.to >= year);

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  return response.json() as Promise<T>;
}

export const fetchManifest = (tilesUrl: string) => fetchJson<Manifest>(`${tilesUrl}/manifest.json`);

export const fetchRelief = (tilesUrl: string) => fetchJson<Relief>(`${tilesUrl}/relief.json`);

export const fetchTerritories = async (tilesUrl: string, epoch: Epoch): Promise<Territory[]> =>
  epoch.files ? readIndex(await fetchJson<EpochIndex>(`${tilesUrl}/${epoch.files.index}`)) : [];

export const fetchCities = async (tilesUrl: string, { cities }: Manifest): Promise<City[]> =>
  readCities(await fetchJson<CityIndex>(`${tilesUrl}/${cities}`));
