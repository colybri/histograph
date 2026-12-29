/** The drawing of the welcome: a neural network that turns into the graph of the cities. */

type Point = [x: number, y: number];

interface Node {
  column: number;
  /** Where it is in the neural network, from 0 to 1. */
  start: Point;
  /** Its place among the ones that leave at different moments, from 0 to 1. */
  delay: number;
}

const COLUMNS = 6;
const NODES = 126;
/** In seconds. The network lasts at least this, and longer if the map is not ready. */
const NETWORK = 1.7;
/** Without the map by then, it is better to see how it loads. */
const PATIENCE = 6;
/** From when the nodes leave for their cities until the map is uncovered. */
const OPENING = 3.1;

/** From 0 to 1 between two moments, slowly at both ends. */
export function span(time: number, from: number, to: number): number {
  const part = Math.min(1, Math.max(0, (time - from) / (to - from)));
  return part * part * (3 - 2 * part);
}

/** The same numbers every time, so that the drawing is always the same one. */
function* numbers(seed: number): Generator<number, never> {
  for (let last = seed; ; ) {
    last = (last * 16807) % 2147483647;
    yield last / 2147483647;
  }
}

export function layOut(count = NODES) {
  const random = numbers(7);
  const next = () => random.next().value;
  const rows = Math.ceil(count / COLUMNS);
  const nodes = Array.from({ length: count }, (_, i): Node => {
    const column = i % COLUMNS;
    const row = (Math.floor(i / COLUMNS) + 0.5) / rows;
    return {
      column,
      start: [
        0.13 + (0.74 * column) / (COLUMNS - 1) + (next() - 0.5) * 0.02,
        0.06 + 0.72 * row + (next() - 0.5) * 0.02,
      ],
      delay: next(),
    };
  });
  // Each one with two of the closest ones in the next column.
  const links = nodes.flatMap(({ column, start }, i) => {
    const closest = nodes
      .map((node, j) => ({ j, far: Math.abs(node.start[1] - start[1]), column: node.column }))
      .filter((other) => other.column === column + 1)
      .sort((a, b) => a.far - b.far);
    return closest.length
      ? [0, 1].map(() => ({
          from: i,
          to: closest[Math.floor(next() * Math.min(6, closest.length))]?.j ?? i,
          delay: next(),
        }))
      : [];
  });
  return { nodes, links };
}

/** Each city with its two closest ones. */
export const neighbours = (points: readonly Point[]): [number, number][] =>
  points.flatMap(([x, y], i) =>
    points
      .map(([u, v], j) => ({ j, far: Math.hypot(u - x, v - y) }))
      .filter(({ j }) => j !== i)
      .sort((a, b) => a.far - b.far)
      .slice(0, 2)
      .map(({ j }): [number, number] => [i, j]),
  );

interface Options {
  /** Where the cities are on the screen, the main one first. It waits for them. */
  cities: Promise<Point[]>;
  /** How much of history has gone by, from 0 to 1, and how much of the map is uncovered. */
  onStep: (history: number, uncovered: number) => void;
  onEnd: () => void;
}
/** Draws it over the map until it ends, or until the function that it returns is called. */
export function drawNetwork(canvas: HTMLCanvasElement, { cities, onStep, onEnd }: Options) {
  const context = canvas.getContext('2d');
  const { clientWidth: width, clientHeight: height } = canvas;
  const scale = Math.min(2, devicePixelRatio);
  canvas.width = width * scale;
  canvas.height = height * scale;
  const style = getComputedStyle(canvas);
  const [sea, ink, accent] = ['--sea', '--ink', '--accent'].map((name) =>
    style.getPropertyValue(name),
  ) as [string, string, string];

  const { nodes, links } = layOut();
  let targets: Point[] | undefined;
  let graph: [number, number][] = [];
  let leaving = Number.POSITIVE_INFINITY;
  const started = performance.now();
  const now = () => (performance.now() - started) / 1000;
  let frame = 0;
  const stop = () => {
    cancelAnimationFrame(frame);
    frame = -1;
  };
  const end = () => {
    if (frame === -1) return;
    stop();
    onEnd();
  };
  cities.then((points) => {
    if (!points.length) return end();
    targets = nodes.map((_, i) => points[i % points.length] as Point);
    graph = neighbours(points.slice(0, nodes.length));
    leaving = Math.max(NETWORK, now());
  }, end);

  const draw = () => {
    const time = now();
    if (!context || time > leaving + OPENING || (!targets && time > PATIENCE)) return end();
    frame = requestAnimationFrame(draw);
    // Since they left. Before, it is under 0.
    const since = time - leaving;
    const uncovered = span(since, 1.2, 2.9) ** 1.4;
    onStep(span(time, 0.2, Math.min(leaving, PATIENCE) + 2.7), uncovered);

    context.setTransform(scale, 0, 0, scale, 0, 0);
    context.globalAlpha = 1;
    context.clearRect(0, 0, width, height);
    context.fillStyle = sea;
    context.fillRect(0, 0, width, height);
    const [x, y] = targets?.[0] ?? [0, 0];
    if (uncovered > 0) {
      context.globalCompositeOperation = 'destination-out';
      context.beginPath();
      context.arc(x, y, uncovered * Math.hypot(width, height), 0, 7);
      context.fill();
      context.globalCompositeOperation = 'source-over';
    }

    const points = nodes.map(({ start, delay }, i): Point => {
      const from: Point = [start[0] * width, start[1] * height];
      const to = targets?.[i] ?? from;
      const way = span(since, delay * 0.5, 1 + delay * 0.5);
      return [
        from[0] + (to[0] - from[0]) * way,
        from[1] + (to[1] - from[1]) * way - Math.sin(way * Math.PI) * 30,
      ];
    });
    const at = (i: number) => points[i] as Point;
    context.strokeStyle = ink;
    context.lineWidth = 1;
    for (const { from, to, delay } of links) {
      const { column } = nodes[from] as Node;
      const there =
        span(time, 0.25 + column * 0.16, 0.7 + column * 0.16) * (1 - span(since, 0, 0.6));
      if (!there) continue;
      const [[a, b], [c, d]] = [at(from), at(to)];
      context.globalAlpha = 0.3 * there;
      line(context, [a, b], [a + (c - a) * there, b + (d - b) * there]);
      // What goes from one to the next, again and again while it waits.
      const step = (time * 1.5 - column * 0.22 - delay * 0.2) % 2;
      if (step <= 0 || step >= 1) continue;
      context.globalAlpha = there;
      dot(context, [a + (c - a) * step, b + (d - b) * step], 2.4, accent);
    }

    const left = 1 - span(since, 2.4, OPENING);
    context.globalAlpha = 0.6 * span(since, 0.7, 1.4) * left;
    if (context.globalAlpha) for (const [i, j] of graph) line(context, at(i), at(j));
    // The main one, over the others.
    for (let i = nodes.length - 1; i >= 0; i--) {
      const { column } = nodes[i] as Node;
      const size = span(time, column * 0.14, column * 0.14 + 0.35);
      context.globalAlpha = size * left;
      dot(context, at(i), (i ? 3.4 : 7) * size, i ? ink : accent);
    }
  };
  draw();
  return stop;
}

function line(context: CanvasRenderingContext2D, from: Point, to: Point) {
  context.beginPath();
  context.moveTo(...from);
  context.lineTo(...to);
  context.stroke();
}

function dot(context: CanvasRenderingContext2D, at: Point, radius: number, colour: string) {
  context.fillStyle = colour;
  context.beginPath();
  context.arc(...at, radius, 0, 7);
  context.fill();
}
