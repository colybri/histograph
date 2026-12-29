import type { RouteKind } from './data.ts';
import { PALETTES } from './style.ts';
import type { Theme } from './theme.ts';

/** Each drawing fits in a square of 24, so that the classes can be told without the colour. */
export const ROUTE_PATHS: Record<RouteKind, string> = {
  // A pair of scales.
  trade: 'M12 4v16M8 20h8M5 7h14M5 7l-3 7h6zM19 7l-3 7h6z',
  // A shield.
  military: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z',
  // A compass.
  exploration: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM15.5 8.5l-2 5-5 2 2-5z',
  // Someone who walks.
  migration:
    'M13 5.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM8 14v-3l4-3 3 3.5 3 1M12 8l-1 6 3 3 1 5M11 14l-1 4-3 4',
  // A temple.
  cultural: 'M3 9l9-6 9 6zM5 9v9M10 9v9M14 9v9M19 9v9M3 21h18',
  // A road.
  road: 'M8 3L4 21M16 3l4 18M12 4v3M12 11v3M12 18v3',
  // Its waves.
  river: 'M3 7c3-3 6 3 9 0s6 3 9 0M3 12.5c3-3 6 3 9 0s6 3 9 0M3 18c3-3 6 3 9 0s6 3 9 0',
};
export const ROUTE_KINDS = Object.keys(ROUTE_PATHS) as RouteKind[];

/** The mark in the middle of a leg. Drawn at twice its size. */
export function routeIcon(kind: RouteKind, theme: Theme): ImageData {
  const { paper, [kind]: colour } = PALETTES[theme];
  const size = 40;
  const canvas = new OffscreenCanvas(size, size);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('The browser cannot draw');
  context.beginPath();
  context.arc(size / 2, size / 2, size / 2 - 2, 0, Math.PI * 2);
  context.fillStyle = paper;
  context.fill();
  context.strokeStyle = colour;
  context.lineWidth = 3;
  context.stroke();
  context.translate(size / 2 - 12, size / 2 - 12);
  context.lineWidth = 2;
  context.lineCap = 'round';
  context.lineJoin = 'round';
  // Smaller than its circle.
  context.translate(1.2, 1.2);
  context.scale(0.9, 0.9);
  context.stroke(new Path2D(ROUTE_PATHS[kind]));
  return context.getImageData(0, 0, size, size);
}
