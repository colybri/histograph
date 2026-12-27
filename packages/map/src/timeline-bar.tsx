import { type Era, toAstronomicalYear, toHistoricalYear } from '@histograph/domain';
import { type FormEvent, type KeyboardEvent, useMemo } from 'react';
import { formatYear, t } from './text.ts';
import type { Timeline } from './timeline.ts';

/** Finer than any screen, so that every year can be reached by dragging. */
const STEPS = 100_000;
const MARKS = [-999, 1, 500, 1000, 1500, 1800, 1900];

interface Props {
  timeline: Timeline;
  year: number;
  onChange: (year: number) => void;
  playing: boolean;
  onPlay: (playing: boolean) => void;
}

export function TimelineBar({ timeline, year, onChange, playing, onPlay }: Props) {
  const move = (years: number) => onChange(timeline.clamp(year + years));
  const marks = useMemo(
    () =>
      [timeline.first, ...MARKS, timeline.last].map((mark) => ({
        mark,
        left: timeline.positionOf(mark) * 100,
      })),
    [timeline],
  );

  // The arrows of a slider move it one step, which here would be a fraction of a year.
  const onKeyDown = (event: KeyboardEvent) => {
    const years: Record<string, number> = {
      ArrowLeft: -1,
      ArrowDown: -1,
      ArrowRight: 1,
      ArrowUp: 1,
      PageDown: -100,
      PageUp: 100,
      Home: Number.NEGATIVE_INFINITY,
      End: Number.POSITIVE_INFINITY,
    };
    const change = years[event.key];
    if (change === undefined) return;
    event.preventDefault();
    move(change);
  };

  return (
    <section className="atlas-timeline" aria-label={t.timeline}>
      <div className="atlas-controls">
        <output className="atlas-year" aria-live={playing ? 'off' : 'polite'}>
          {formatYear(year)}
        </output>
        <div className="atlas-steps">
          <button type="button" aria-label={t.backTen} onClick={() => move(-10)}>
            −10
          </button>
          <button type="button" aria-label={t.back} onClick={() => move(-1)}>
            −1
          </button>
          <button type="button" className="atlas-play" onClick={() => onPlay(!playing)}>
            {playing ? t.pause : t.play}
          </button>
          <button type="button" aria-label={t.forward} onClick={() => move(1)}>
            +1
          </button>
          <button type="button" aria-label={t.forwardTen} onClick={() => move(10)}>
            +10
          </button>
        </div>
        <YearForm year={year} onChange={(chosen) => onChange(timeline.clamp(chosen))} />
      </div>
      <div className="atlas-track">
        <input
          type="range"
          aria-label={t.year}
          aria-valuetext={formatYear(year)}
          min={0}
          max={STEPS}
          value={Math.round(timeline.positionOf(year) * STEPS)}
          onChange={(event) => onChange(timeline.yearAt(Number(event.target.value) / STEPS))}
          onKeyDown={onKeyDown}
        />
        <div className="atlas-marks" aria-hidden="true">
          {marks.map(({ mark, left }) => (
            <span key={mark} style={{ left: `${left}%` }}>
              {formatYear(mark)}
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}

function YearForm({ year, onChange }: Pick<Props, 'year' | 'onChange'>) {
  const shown = toHistoricalYear(year);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const chosen = Number(data.get('year'));
    if (Number.isInteger(chosen) && chosen > 0) {
      onChange(toAstronomicalYear({ year: chosen, era: data.get('era') as Era }));
    }
  };
  // The key brings the fields up to date when the year changes elsewhere.
  return (
    <form className="atlas-goto" aria-label={t.goToYear} onSubmit={submit} key={year}>
      <input
        name="year"
        type="number"
        inputMode="numeric"
        aria-label={t.goToYear}
        min={1}
        max={4000}
        required
        defaultValue={shown.year}
      />
      <select name="era" aria-label={t.era} defaultValue={shown.era}>
        <option value="BC">{t.bc}</option>
        <option value="AD">{t.ad}</option>
      </select>
      <button type="submit">{t.go}</button>
    </form>
  );
}
