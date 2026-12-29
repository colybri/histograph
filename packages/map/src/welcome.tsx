import { type ReactNode, useEffect, useRef, useState } from 'react';
import type { HistoryMap } from './history-map.ts';
import { formatYear, t } from './text.ts';

const FIRST_YEAR = -3999;

/**
 * What is seen the first time that someone comes, while the map loads. The page says whether
 * there is one, with `data-welcome` in its html element, before anything is drawn.
 */
export function Welcome({
  brand,
  map,
  year,
}: {
  brand: ReactNode;
  /** Once it can be used. */
  map: HistoryMap | null;
  /** The one that the map opens in. */
  year: number;
}) {
  const [isOver, setIsOver] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const text = useRef<HTMLDivElement>(null);
  const date = useRef<HTMLParagraphElement>(null);
  const ready = useRef(Promise.withResolvers<HistoryMap>());

  useEffect(() => {
    if (map) ready.current.resolve(map);
  }, [map]);

  useEffect(() => {
    const { dataset } = document.documentElement;
    const end = () => {
      delete dataset.welcome;
      setIsOver(true);
    };
    if (dataset.welcome === undefined) return end();
    let stop: (() => void) | undefined;
    const cities = ready.current.promise.then((one) => one.mainCities());
    import('./network.ts').then(({ drawNetwork }) => {
      if (dataset.welcome === undefined || !canvas.current) return;
      stop = drawNetwork(canvas.current, {
        cities,
        onStep: (history, uncovered) => {
          if (date.current) {
            date.current.textContent = formatYear(
              Math.round(FIRST_YEAR + (year - FIRST_YEAR) * history),
            );
          }
          if (text.current) text.current.style.opacity = String(1 - uncovered * 3);
        },
        onEnd: end,
      });
      dataset.welcome = 'drawn';
    }, end);
    // Whoever wants to do something does not have to wait for it.
    addEventListener('keydown', end);
    return () => {
      stop?.();
      delete dataset.welcome;
      removeEventListener('keydown', end);
    };
  }, []);

  if (isOver) return null;
  return (
    <div className="atlas-welcome">
      <div aria-hidden="true">
        <canvas ref={canvas} />
        <div ref={text} className="atlas-welcome-text">
          <div className="atlas-brand">{brand}</div>
          <p ref={date}>{formatYear(FIRST_YEAR)}</p>
        </div>
      </div>
      <button
        type="button"
        onClick={() => {
          delete document.documentElement.dataset.welcome;
          setIsOver(true);
        }}
      >
        {t.skip}
      </button>
    </div>
  );
}
