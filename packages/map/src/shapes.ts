import clipping from 'polygon-clipping';

/** Borders in GeoJSON, in degrees. */
export interface Shape {
  type: 'MultiPolygon';
  coordinates: number[][][][];
}
type Polygons = Parameters<typeof clipping.union>[0];

/** About a metre. */
const DECIMALS = 5;
const round = (value: number) => Number(value.toFixed(DECIMALS));

/** Adds a polygon to some borders, or takes it from them. Null if nothing is left. */
export function redraw(
  shape: Shape | null,
  polygon: number[][][],
  action: 'add' | 'remove',
): Shape | null {
  const before = (shape?.coordinates ?? []) as Polygons;
  const drawn = polygon.map((ring) => ring.map(([x = 0, y = 0]) => [round(x), round(y)]));
  const after =
    action === 'add'
      ? clipping.union(before, [drawn] as Polygons)
      : clipping.difference(before, [drawn] as Polygons);
  return after.length ? { type: 'MultiPolygon', coordinates: after } : null;
}

/** Reads the borders in a GeoJSON text, also inside of features. Null if it has none. */
export function readShape(text: string): Shape | null {
  let polygons: number[][][][] = [];
  const read = (value: unknown): void => {
    const { type, coordinates, geometry, features } = (value ?? {}) as Record<string, unknown>;
    if (type === 'FeatureCollection' && Array.isArray(features)) features.forEach(read);
    else if (type === 'Feature') read(geometry);
    else if (type === 'Polygon') polygons.push(coordinates as number[][][]);
    else if (type === 'MultiPolygon') polygons = polygons.concat(coordinates as number[][][][]);
  };
  try {
    read(JSON.parse(text));
    const [first, ...others] = polygons.map((polygon) =>
      // The third number of a point is its height.
      polygon.map((ring) => ring.map(([x, y]) => [round(x ?? NaN), round(y ?? NaN)])),
    ) as unknown as Polygons[];
    if (!first) return null;
    const joined = clipping.union(
      [first] as unknown as Polygons,
      ...(others.map((p) => [p]) as unknown as Polygons[]),
    );
    return joined.length ? { type: 'MultiPolygon', coordinates: joined } : null;
  } catch {
    return null;
  }
}

/** West, south, east and north. */
export function boundsOf({ coordinates }: Shape): [number, number, number, number] {
  const points = coordinates.flatMap(([outer]) => outer ?? []);
  let [west, south, east, north] = [180, 90, -180, -90];
  for (const [x = 0, y = 0] of points) {
    west = Math.min(west, x);
    south = Math.min(south, y);
    east = Math.max(east, x);
    north = Math.max(north, y);
  }
  return [west, south, east, north];
}
