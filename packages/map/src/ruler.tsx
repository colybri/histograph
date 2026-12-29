import { type PointerEvent, useRef } from 'react';
import type { Period } from './evolution.ts';
import { formatYear } from './text.ts';
import type { Timeline } from './timeline.ts';

const PIXELS_PER_YEAR = 5;
/** On each side of the needle. Enough for a very wide screen. */
const YEARS = 260;
const HEIGHT = 56;
/** Less than this is a press, not a drag. In pixels. */
const STILL = 4;

/** What a state covered between two years. */
export interface Extent extends Period {
  areaKm2: number;
}

/**
 * A ruler of years that slides under a needle. Behind it, what the state that is open covered in
 * each one. It is only for pointers: the slider of the whole history also works with the keyboard.
 */
export function Ruler({
  timeline,
  year,
  extents,
  onChange,
}: {
  timeline: Timeline;
  year: number;
  extents: readonly Extent[];
  onChange: (year: number) => void;
}) {
  const drag = useRef<{ x: number; year: number; moved: boolean } | null>(null);
  const placeOf = (other: number) => (other - year) * PIXELS_PER_YEAR;
  const isNear = (other: number) => Math.abs(other - year) < YEARS;

  const start = (event: PointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { x: event.clientX, year, moved: false };
  };
  const move = ({ clientX }: PointerEvent) => {
    const from = drag.current;
    if (!from) return;
    from.moved ||= Math.abs(clientX - from.x) >= STILL;
    if (from.moved) onChange(timeline.clamp(from.year - (clientX - from.x) / PIXELS_PER_YEAR));
  };
  const end = (event: PointerEvent<HTMLDivElement>) => {
    const from = drag.current;
    drag.current = null;
    if (!from || from.moved) return;
    const { left, width } = event.currentTarget.getBoundingClientRect();
    onChange(timeline.clamp(year + (event.clientX - left - width / 2) / PIXELS_PER_YEAR));
  };

  const ticks: number[] = [];
  for (let tick = Math.ceil((year - YEARS) / 5) * 5; isNear(tick) || tick < year; tick += 5) {
    if (tick >= timeline.first && tick <= timeline.last) ticks.push(tick);
  }
  const largest = Math.max(...extents.map(({ areaKm2 }) => areaKm2));
  return (
    <div
      className="atlas-ruler"
      aria-hidden="true"
      onPointerDown={start}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={() => {
        drag.current = null;
      }}
    >
      <svg width="2" height={HEIGHT} aria-hidden="true">
        {extents
          .filter(({ from, to }) => from < year + YEARS && to > year - YEARS)
          .map(({ from, to, areaKm2 }) => {
            const [left, right] = [Math.max(from, year - YEARS), Math.min(to + 1, year + YEARS)];
            // The square root, or the small ones would not be seen.
            const height = Math.sqrt(areaKm2 / largest) * (HEIGHT - 6);
            return (
              <rect
                key={from}
                x={placeOf(left)}
                y={HEIGHT - height}
                width={(right - left) * PIXELS_PER_YEAR}
                height={height}
              />
            );
          })}
      </svg>
      {ticks.map((tick) => (
        <span
          key={tick}
          className={tick % 50 ? (tick % 10 ? 'atlas-tick' : 'atlas-tick-ten') : 'atlas-tick-fifty'}
          style={{ left: `calc(50% + ${placeOf(tick)}px)` }}
        >
          {/* There is no year 0. */}
          {tick % 50 === 0 && <b>{formatYear(tick || 1)}</b>}
        </span>
      ))}
      <i />
    </div>
  );
}
