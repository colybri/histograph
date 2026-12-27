/** Two nodes that touch on the map, and how often they do. */
export type Edge = readonly [a: string, b: string, weight: number];

/**
 * Gives each node a colour different from its neighbours'. With more neighbours than colours
 * it repeats the one that they share least. The same input always gives the same colours.
 */
export function assignColours(
  nodes: readonly string[],
  edges: readonly Edge[],
  colours: number,
): Map<string, number> {
  const neighbours = new Map<string, [string, number][]>(nodes.map((node) => [node, []]));
  for (const [a, b, weight] of edges) {
    neighbours.get(a)?.push([b, weight]);
    neighbours.get(b)?.push([a, weight]);
  }
  const weightOf = (node: string) =>
    (neighbours.get(node) ?? []).reduce((total, [, weight]) => total + weight, 0);
  const order = nodes
    .map((node) => ({ node, weight: weightOf(node) }))
    .sort((a, b) => b.weight - a.weight || (a.node < b.node ? -1 : 1));

  const assigned = new Map<string, number>();
  const uses = new Array<number>(colours).fill(0);
  for (const { node } of order) {
    const conflict = new Array<number>(colours).fill(0);
    for (const [neighbour, weight] of neighbours.get(node) ?? []) {
      const colour = assigned.get(neighbour);
      if (colour !== undefined) conflict[colour] = (conflict[colour] ?? 0) + weight;
    }
    let best = 0;
    for (let colour = 1; colour < colours; colour++) {
      const difference = (conflict[colour] ?? 0) - (conflict[best] ?? 0);
      // Between equals, the least used one, so that the map does not lean towards a colour.
      if (difference < 0 || (difference === 0 && (uses[colour] ?? 0) < (uses[best] ?? 0))) {
        best = colour;
      }
    }
    assigned.set(node, best);
    uses[best] = (uses[best] ?? 0) + 1;
  }
  return assigned;
}
