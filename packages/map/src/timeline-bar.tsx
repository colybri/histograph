import { type Era, toAstronomicalYear, toHistoricalYear } from '@histograph/domain';
import { type KeyboardEvent, type ReactNode, useEffect, useMemo, useState } from 'react';
import { IconButton } from './icons.tsx';
import { type Extent, Ruler } from './ruler.tsx';
import { formatYear, t } from './text.ts';
import type { Timeline } from './timeline.ts';

/** Finer than any screen, so that every year can be reached by dragging. */
const STEPS = 100_000;
const MARKS = [-999, 1, 500, 1000, 1500, 1800, 1900];
const SPEEDS = [
  ['¼', 0.25],
  ['½', 0.5],
  ['1', 1],
  ['2', 2],
  ['4', 4],
] as const;

interface Props {
  timeline: Timeline;
  year: number;
  /** What the state that is open covered in each year. */
  extents: readonly Extent[];
  onChange: (year: number) => void;
  /** Goes to the next change of a border, or to the one before. */
  onJump: (direction: 1 | -1) => void;
  playing: boolean;
  onPlay: (playing: boolean) => void;
  speed: number;
  onSpeed: (speed: number) => void;
  children: ReactNode;
}

export function TimelineBar({
  timeline,
  year,
  extents,
  onChange,
  onJump,
  playing,
  onPlay,
  speed,
  onSpeed,
  children,
}: Props) {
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
        <div className="atlas-steps">
          <IconButton
            above
            className="atlas-play"
            icon={playing ? 'pause' : 'play'}
            label={playing ? t.pause : t.play}
            onClick={() => onPlay(!playing)}
          />
          <IconButton above icon="previous" label={t.previousChange} onClick={() => onJump(-1)} />
          <IconButton above icon="back" label={t.back} onClick={() => move(-1)} />
          <IconButton above icon="forward" label={t.forward} onClick={() => move(1)} />
          <IconButton above icon="next" label={t.nextChange} onClick={() => onJump(1)} />
        </div>
        <output className="atlas-hidden" aria-live={playing ? 'off' : 'polite'}>
          {formatYear(year)}
        </output>
        <YearForm year={year} onChange={(chosen) => onChange(timeline.clamp(chosen))} />
        <fieldset className="atlas-speeds">
          <legend className="atlas-hidden">{t.speed}</legend>
          {SPEEDS.map(([name, value]) => (
            <button
              key={name}
              type="button"
              aria-label={`${t.speed} ${name}`}
              aria-pressed={value === speed}
              onClick={() => onSpeed(value)}
            >
              {name}
            </button>
          ))}
        </fieldset>
      </div>
      <Ruler timeline={timeline} year={year} extents={extents} onChange={onChange} />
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
      {children}
    </section>
  );
}

/** The year itself, which can be written over. */
function YearForm({ year, onChange }: Pick<Props, 'year' | 'onChange'>) {
  const shown = toHistoricalYear(year);
  const [text, setText] = useState(String(shown.year));
  useEffect(() => setText(String(shown.year)), [shown.year]);

  const go = (era: Era) => {
    const chosen = Number(text);
    if (Number.isInteger(chosen) && chosen > 0) onChange(toAstronomicalYear({ year: chosen, era }));
    // Also when the year does not change, because it was out of the timeline.
    setText(String(shown.year));
  };
  return (
    <form
      className="atlas-year"
      aria-label={t.goToYear}
      onSubmit={(event) => {
        event.preventDefault();
        go(shown.era);
      }}
    >
      <input
        inputMode="numeric"
        autoComplete="off"
        aria-label={t.goToYear}
        maxLength={4}
        value={text}
        onFocus={({ target }) => target.select()}
        onChange={({ target }) => setText(target.value.replace(/\D/g, ''))}
        onBlur={() => text !== String(shown.year) && go(shown.era)}
      />
      <button
        type="button"
        title={t.changeEra}
        // The field keeps the focus, or leaving it would already take what is written in it.
        onPointerDown={(event) => event.preventDefault()}
        onClick={() => go(shown.era === 'BC' ? 'AD' : 'BC')}
      >
        {shown.era === 'BC' ? t.bc : t.ad}
      </button>
    </form>
  );
}
