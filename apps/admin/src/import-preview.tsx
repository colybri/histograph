import { ImportMap } from '@histograph/map/editor';
import { useEffect, useMemo, useState } from 'react';
import { TILES_URL } from './change-form.tsx';
import t from './i18n/es.json';
import { type Item, isLand } from './import-rows.ts';
import { formatPeriod, formatYear } from './years.ts';

/** How long the whole time takes to play, and how often it moves. */
const PLAY_MS = 8000;
const STEP_MS = 200;
/** More lines than these do not help to understand anything. */
const MAX_LINES = 12;

const texts = t.import;

/** What the files would add to the map, year by year. */
export default function ImportPreview({ items }: { items: Item[] }) {
  const drawn = useMemo(
    () => items.flatMap(({ geometry, ...item }) => (geometry ? [{ ...item, geometry }] : [])),
    [items],
  );
  const [first, last] = useMemo(
    () => [Math.min(...drawn.map(({ from }) => from)), Math.max(...drawn.map(({ to }) => to))],
    [drawn],
  );
  const [chosen, setYear] = useState(first);
  // The files can change while someone looks at them.
  const year = Math.min(Math.max(chosen, first), last);
  const [isPlaying, setIsPlaying] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isPlaying) return;
    const step = Math.max(1, Math.round(((last - first) * STEP_MS) / PLAY_MS));
    const timer = setInterval(() => setYear((now) => Math.min(now + step, last)), STEP_MS);
    return () => clearInterval(timer);
  }, [isPlaying, first, last]);
  useEffect(() => {
    if (year >= last) setIsPlaying(false);
  }, [year, last]);

  const all = useMemo(() => drawn.map(({ title, geometry }) => ({ title, geometry })), [drawn]);
  const now = useMemo(
    () => drawn.filter(({ from, to }) => from <= year && to >= year),
    [drawn, year],
  );
  const lands = drawn.filter(({ geometry }) => isLand(geometry));
  const places = now.filter(({ geometry }) => geometry.type === 'Point').length;
  const routes = now.filter(({ kind }) => kind === 'route').length;
  const here = now
    .filter(({ geometry }) => isLand(geometry))
    .map(({ title, stage, stageTo }) => (stage && stageTo >= year ? `${title}: ${stage}` : title));

  return (
    <section className="map-column" aria-label={texts.preview}>
      <ImportMap
        tilesUrl={TILES_URL}
        year={year}
        shown={now}
        all={all}
        onError={() => setError(t.errors.UNKNOWN)}
      />
      {error && <p role="alert">{error}</p>}
      <div className="timeline">
        <div className="tools">
          <button
            type="button"
            className="secondary"
            disabled={first === last}
            onClick={() => {
              if (!isPlaying && year >= last) setYear(first);
              setIsPlaying(!isPlaying);
            }}
          >
            {isPlaying ? texts.stop : texts.play}
          </button>
          <strong>{formatYear(year)}</strong>
          <span role="status">
            {[
              ...here,
              ...(places ? [`${places} ${places === 1 ? texts.place : texts.places}`] : []),
              ...(routes ? [`${routes} ${routes === 1 ? texts.route : texts.routes}`] : []),
            ].join(' · ') || texts.nothingYet}
          </span>
        </div>
        <input
          type="range"
          aria-label={texts.year}
          aria-valuetext={formatYear(year)}
          min={first}
          max={last}
          value={year}
          onChange={({ target }) => {
            setIsPlaying(false);
            setYear(Number(target.value));
          }}
        />
        {lands.length > 0 && lands.length <= MAX_LINES && (
          <ul className="spans">
            {lands.map(({ file, row, title, stage, from, to }) => (
              <li key={`${file} ${row}`}>
                <button
                  type="button"
                  className="secondary"
                  aria-pressed={from <= year && to >= year}
                  onClick={() => {
                    setIsPlaying(false);
                    setYear(from);
                  }}
                >
                  <span
                    className="span"
                    style={{
                      marginInlineStart: `${((from - first) / (last - first + 1)) * 100}%`,
                      width: `${((to - from + 1) / (last - first + 1)) * 100}%`,
                    }}
                  />
                  {stage || title} <small>{formatPeriod(from, to)}</small>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
