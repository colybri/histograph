import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import { PMTiles } from 'pmtiles';
import type { Epoch } from './data.ts';

/** Close enough for the shape of a small state, and still a handful of tiles. */
const ZOOM = 2;
const TILES = 2 ** ZOOM;

/** In degrees. The east is over 180 when it crosses the antimeridian. */
export type Bounds = [west: number, south: number, east: number, north: number];

export interface Silhouette {
  /** The path of an SVG, in a box of 24 by 24. */
  path: string;
  hue: number;
  shade: number;
  bounds: Bounds;
}

type Rings = [x: number, y: number][][];

/** Rings in units of the world, from 0 to 1, and the box around them. */
function place(rings: Rings) {
  const xs = rings.flat().map(([x]) => x);
  // A state across the antimeridian would be as wide as the world.
  const wraps = Math.max(...xs) - Math.min(...xs) > 0.5;
  const placed = wraps
    ? rings.map((ring) => ring.map(([x, y]): [number, number] => [x < 0.5 ? x + 1 : x, y]))
    : rings;
  let [west, north, east, south] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of placed.flat()) {
    west = Math.min(west, x);
    east = Math.max(east, x);
    north = Math.min(north, y);
    south = Math.max(south, y);
  }
  return { placed, west, north, east, south };
}

const latitudeOf = (y: number) => (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI;

export function boundsOf(rings: Rings): Bounds {
  const { west, north, east, south } = place(rings);
  return [west * 360 - 180, latitudeOf(south), east * 360 - 180, latitudeOf(north)];
}

/** The path of a shape, as large as the box allows. */
export function toPath(rings: Rings): string {
  const { placed, west, north, east, south } = place(rings);
  const scale = 20 / Math.max(east - west, south - north, 1e-9);
  const fit = ([x, y]: [number, number]) => [
    (12 + (x - (west + east) / 2) * scale).toFixed(1),
    (12 + (y - (north + south) / 2) * scale).toFixed(1),
  ];
  return placed
    .map((ring) => {
      const points = ring.map((point) => fit(point).join(' '));
      const distinct = points.filter((point, i) => point !== points[i - 1]);
      return distinct.length > 2 ? `M${distinct.join('L')}z` : '';
    })
    .join('');
}

/** The shape of every territory of an epoch, by its id, taken from the tiles of the map. */
export async function fetchSilhouettes(
  tilesUrl: string,
  { files }: Epoch,
): Promise<Map<number, Silhouette>> {
  if (!files) return new Map();
  const archive = new PMTiles(`${tilesUrl}/${files.tiles}`);
  const found = new Map<number, { rings: Rings; hue: number; shade: number }>();
  const places = Array.from({ length: TILES * TILES }, (_, i) => [
    i % TILES,
    Math.floor(i / TILES),
  ]);
  await Promise.all(
    places.map(async ([column = 0, row = 0]) => {
      const answer = await archive.getZxy(ZOOM, column, row);
      if (!answer) return;
      const { layers } = new VectorTile(new PbfReader(new Uint8Array(answer.data)));
      for (const name of ['territories', 'realms']) {
        const layer = layers[name];
        for (let i = 0; i < (layer?.length ?? 0); i++) {
          const feature = layer?.feature(i);
          // The borders are lines, in the same layers.
          if (feature?.id === undefined || feature.type !== 3) continue;
          const { hue, shade } = feature.properties;
          const shape = found.get(feature.id) ?? {
            rings: [],
            hue: Number(hue),
            shade: Number(shade),
          };
          for (const ring of feature.loadGeometry()) {
            shape.rings.push(
              ring.map(({ x, y }) => [
                (column + x / feature.extent) / TILES,
                (row + y / feature.extent) / TILES,
              ]),
            );
          }
          found.set(feature.id, shape);
        }
      }
    }),
  );
  return new Map(
    [...found].map(([id, { rings, hue, shade }]) => [
      id,
      { path: toPath(rings), hue, shade, bounds: boundsOf(rings) },
    ]),
  );
}
