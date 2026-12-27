import { expect, it } from 'vitest';
import { assignColours, type Edge } from '../src/import/colours.ts';

const nodes = ['a', 'b', 'c', 'd'];

it('gives neighbours different colours, always the same ones', () => {
  const edges: Edge[] = [
    ['a', 'b', 1],
    ['b', 'c', 1],
    ['a', 'c', 1],
    ['c', 'd', 1],
  ];
  const colours = assignColours(nodes, edges, 3);
  for (const [a, b] of edges) expect(colours.get(a)).not.toBe(colours.get(b));
  expect(assignColours(nodes.toReversed(), edges.toReversed(), 3)).toEqual(new Map(colours));
});

it('with too few colours, repeats one between those that touch least', () => {
  const colours = assignColours(
    nodes.slice(0, 3),
    [
      ['a', 'b', 9],
      ['b', 'c', 5],
      ['a', 'c', 1],
    ],
    2,
  );
  expect(colours.get('a')).toBe(colours.get('c'));
  expect(colours.get('a')).not.toBe(colours.get('b'));
});
