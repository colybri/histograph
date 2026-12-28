import { expect, it } from 'vitest';
import { boundsOf, readLines, readShape, redraw, type Shape } from '../src/shapes.ts';

const box = (west: number, east: number) => [
  [
    [west, 0],
    [east, 0],
    [east, 1],
    [west, 1],
    [west, 0],
  ],
];
const shape = (...polygons: number[][][][]): Shape => ({
  type: 'MultiPolygon',
  coordinates: polygons,
});

it('draws, adds and removes land', () => {
  const start = redraw(null, box(0, 2), 'add');
  expect(start).toEqual(shape(box(0, 2)));
  expect(boundsOf(redraw(start, box(1, 4), 'add') as Shape)).toEqual([0, 0, 4, 1]);
  expect(redraw(start, box(5, 6), 'add')?.coordinates).toHaveLength(2);
  expect(redraw(start, box(1, 4), 'remove')).toEqual(shape(box(0, 1)));
  expect(redraw(start, box(-1, 3), 'remove')).toBeNull();
  expect(redraw(null, box(0, 1), 'remove')).toBeNull();
});

it('reads borders from any GeoJSON', () => {
  const polygon = { type: 'Polygon', coordinates: box(0, 1) };
  const feature = { type: 'Feature', properties: {}, geometry: polygon };
  const others = { ...feature, geometry: shape(box(3, 4), box(5, 6)) };
  expect(readShape(JSON.stringify(polygon))).toEqual(shape(box(0, 1)));
  expect(
    readShape(JSON.stringify({ type: 'FeatureCollection', features: [feature, others] })),
  ).toEqual(shape(box(0, 1), box(3, 4), box(5, 6)));
  for (const wrong of [
    '',
    '{',
    'null',
    '{"type":"Point","coordinates":[0,0]}',
    '{"type":"Polygon"}',
  ]) {
    expect(readShape(wrong), wrong).toBeNull();
  }
});

it('reads lines from any GeoJSON', () => {
  const line = (...coordinates: number[][]) => ({ type: 'LineString', coordinates });
  const points = [
    [0, 1, 200],
    [0, 1, 210],
    [2, 3.1234567],
  ];
  // Without heights, nor points that repeat the one before.
  const clean = line([0, 1], [2, 3.12346]);
  expect(readLines(JSON.stringify(line(...points)))).toEqual([clean]);
  const several = {
    type: 'MultiLineString',
    coordinates: [
      points,
      [
        [4, 5],
        [6, 7],
      ],
    ],
  };
  const feature = { type: 'Feature', properties: {}, geometry: several };
  expect(readLines(JSON.stringify({ type: 'FeatureCollection', features: [feature] }))).toEqual([
    clean,
    line([4, 5], [6, 7]),
  ]);
  for (const wrong of [
    '',
    'null',
    '{"type":"LineString"}',
    '{"type":"LineString","coordinates":[[0,0]]}',
    '{"type":"LineString","coordinates":[["a","b"],[1,2]]}',
    '{"type":"Point","coordinates":[0,0]}',
  ]) {
    expect(readLines(wrong)).toBeNull();
  }
});
