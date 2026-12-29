import { expect, test } from 'vitest';
import { boundsOf, toPath } from '../src/silhouettes.ts';

test('fills the box with a shape, whatever its size', () => {
  const square: [number, number][] = [
    [0.5, 0.5],
    [0.6, 0.5],
    [0.6, 0.55],
    [0.5, 0.55],
  ];
  expect(toPath([square])).toBe('M2.0 7.0L22.0 7.0L22.0 17.0L2.0 17.0z');
});

test('keeps together a state on both sides of the antimeridian', () => {
  const strip = (from: number, to: number): [number, number][] => [
    [from, 0.2],
    [to, 0.2],
    [to, 0.3],
    [from, 0.3],
  ];
  const path = toPath([strip(0.9, 1), strip(0, 0.1)]);
  expect(path).toBe('M2.0 7.0L12.0 7.0L12.0 17.0L2.0 17.0zM12.0 7.0L22.0 7.0L22.0 17.0L12.0 17.0z');
});

test('leaves out what would not be seen', () => {
  const far: [number, number][] = [
    [0.1, 0.1],
    [0.1, 0.10001],
    [0.10001, 0.1],
  ];
  const large: [number, number][] = [
    [0.2, 0.2],
    [0.4, 0.2],
    [0.4, 0.4],
  ];
  expect(toPath([far, large]).match(/M/g)).toHaveLength(1);
});

test('says where a shape is, also across the antimeridian', () => {
  const strip = (from: number, to: number): [number, number][] => [
    [from, 0.5],
    [to, 0.5],
    [to, 0.6],
    [from, 0.6],
  ];
  const [west, south, east, north] = boundsOf([strip(0.95, 1), strip(0, 0.05)]);
  expect([west, east, north].map(Math.round)).toEqual([162, 198, 0]);
  expect(south).toBeCloseTo(-33.6, 0);
});
