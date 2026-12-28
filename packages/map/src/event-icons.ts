import type { EventKind } from './data.ts';
import { PALETTES, sideColour } from './style.ts';
import type { Theme } from './theme.ts';

/** Each drawing fits in a square of 24, so that the kinds can be told without the colour. */
const DRAWINGS: Record<EventKind, { lines?: string; shape?: string }> = {
  // Two crossed swords.
  battle: {
    lines:
      'M4 3 L18 17 M20 3 L6 17 M13.5 19.5 L20.5 12.5 M10.5 19.5 L3.5 12.5 M18 17 L21 20 M6 17 L3 20',
  },
  // A tower with its battlements.
  siege: {
    shape: 'M4 3 H8 V6 H10 V3 H14 V6 H16 V3 H20 V10 H18 V21 H14 V16 H10 V21 H6 V10 H4 Z',
  },
  // A sheet with its lines and a signature.
  treaty: {
    lines:
      'M5 2.5 H19 V21.5 H5 Z M8.5 7 H15.5 M8.5 11 H15.5 M8.5 16.5 L10.5 14.5 L12.5 17.5 L15.5 15',
  },
  other: {
    shape:
      'M12 2 L14.7 8.6 L21.8 9.1 L16.4 13.7 L18.1 20.6 L12 16.8 L5.9 20.6 L7.6 13.7 L2.2 9.1 L9.3 8.6 Z',
  },
};
export const EVENT_KINDS = Object.keys(DRAWINGS) as EventKind[];

/** A pin whose tip is at the bottom. Drawn at twice its size. */
export function eventIcon(kind: EventKind, theme: Theme): ImageData {
  const { event, paper } = PALETTES[theme];
  const [width, height, radius] = [56, 68, 25];
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('The browser cannot draw');
  const [x, y] = [width / 2, radius + 3];
  context.beginPath();
  context.arc(x, y, radius, Math.PI * 0.75, Math.PI * 0.25);
  context.lineTo(x, height - 3);
  context.closePath();
  context.fillStyle = paper;
  context.fill();
  context.strokeStyle = event;
  context.lineWidth = 4;
  context.lineJoin = 'round';
  context.stroke();

  const { lines, shape } = DRAWINGS[kind];
  const scale = 1.4;
  context.translate(x - 12 * scale, y - 12 * scale);
  context.scale(scale, scale);
  context.fillStyle = event;
  context.lineWidth = 2;
  context.lineCap = 'round';
  if (shape) context.fill(new Path2D(shape));
  if (lines) context.stroke(new Path2D(lines));
  return context.getImageData(0, 0, width, height);
}

/** The head of the arrow of an army, which points to the north. Drawn at twice its size. */
export function arrowIcon(side: number, theme: Theme): ImageData {
  const { ink, paper } = PALETTES[theme];
  const size = 48;
  const canvas = new OffscreenCanvas(size, size);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('The browser cannot draw');
  const head = new Path2D('M24 8 L41 42 L24 34 L7 42 Z');
  context.lineJoin = 'round';
  context.lineWidth = 7;
  context.strokeStyle = paper;
  context.stroke(head);
  context.fillStyle = side > 0 ? sideColour(side) : ink;
  context.fill(head);
  return context.getImageData(0, 0, size, size);
}
