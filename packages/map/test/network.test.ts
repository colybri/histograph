import { expect, test } from 'vitest';
import { layOut, neighbours } from '../src/network.ts';

test('links each node to others in the next column, always in the same way', () => {
  const { nodes, links } = layOut(30);
  expect(links).toHaveLength(50);
  for (const { from, to } of links) {
    expect(nodes[to]?.column).toBe((nodes[from]?.column ?? 0) + 1);
  }
  expect(layOut(30)).toEqual({ nodes, links });
});

test('links each city to its two closest ones', () => {
  const links = neighbours([
    [0, 0],
    [1, 0],
    [3, 0],
    [9, 0],
  ]);
  expect(links.filter(([from]) => from === 0)).toEqual([
    [0, 1],
    [0, 2],
  ]);
  expect(neighbours([[0, 0]])).toEqual([]);
});
