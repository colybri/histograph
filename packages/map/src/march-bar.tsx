import { daysOf } from '@histograph/domain';
import { useEffect, useState } from 'react';
import { addMonths, dateIn, type March, secondsFor, toGrain } from './march.ts';
import { formatDate, t } from './text.ts';

interface Props {
  march: March;
  /** The one of the map, which someone can also change elsewhere. */
  year: number;
  /** Null to go back to seeing whole years. */
  onDay: (march: March, day: number | null, year: number) => void;
}

/** Plays a war, a campaign or a route, or goes through it by steps. */
export function MarchBar({ march, year, onDay }: Props) {
  const { dating, grain } = march;
  const [first, last] = daysOf(dating);
  /** Null until someone plays it or moves it. */
  const [day, setDay] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const show = (next: number) => {
    const shown = Math.min(last, Math.max(first, next));
    setDay(shown);
    onDay(march, shown, dateIn(dating, shown).year);
  };
  const move = (next: number) => {
    setPlaying(false);
    show(next);
  };

  useEffect(() => {
    if (!playing) return;
    const perSecond = (last - first) / secondsFor(last - first);
    // Pressing play at the end starts again.
    let position = day === null || day >= last ? first : day;
    let before = performance.now();
    let frame = 0;
    const advance = (now: number) => {
      // Capped, so that a tab that was hidden does not jump.
      position += (Math.min(now - before, 250) / 1000) * perSecond;
      before = now;
      show(Math.floor(position));
      if (position >= last) return setPlaying(false);
      frame = requestAnimationFrame(advance);
    };
    frame = requestAnimationFrame(advance);
    return () => cancelAnimationFrame(frame);
    // The day changes on every frame, and this one is what changes it.
  }, [playing]);

  // The timeline, or another card, has gone to another year: it is seen whole.
  useEffect(() => {
    if (day === null || dateIn(dating, day).year === year) return;
    setPlaying(false);
    setDay(null);
    onDay(march, null, year);
  }, [year]);
  // The card has closed.
  useEffect(() => () => onDay(march, null, year), []);

  const date = formatDate(toGrain(dateIn(dating, day ?? first), grain));
  const from = day ?? first;
  const byMonths = (months: number) => () => move(addMonths(dating, from, months));
  const steps =
    // Days mean nothing in what lasted for centuries.
    march.isRoute && grain === 'year'
      ? [
          { label: t.backYears, go: byMonths(-120) },
          { label: t.backYear, go: byMonths(-12) },
          { label: t.forwardYear, go: byMonths(12) },
          { label: t.forwardYears, go: byMonths(120) },
        ]
      : [
          { label: t.backMonth, go: byMonths(-1) },
          { label: t.backDay, go: () => move(from - 1) },
          { label: t.forwardDay, go: () => move(from + 1) },
          { label: t.forwardMonth, go: byMonths(1) },
        ];
  return (
    <section className="atlas-march" aria-label={t.march}>
      <output aria-live="off">{day === null ? t.wholeYear : date}</output>
      <div className="atlas-steps">
        <button type="button" className="atlas-play" onClick={() => setPlaying(!playing)}>
          {playing ? t.pause : t.playMarch}
        </button>
        {steps.map(({ label, go }) => (
          <button key={label} type="button" onClick={go}>
            {label}
          </button>
        ))}
      </div>
      <input
        type="range"
        aria-label={t.marchDate}
        aria-valuetext={date}
        min={first}
        max={last}
        value={from}
        onChange={({ target }) => move(Number(target.value))}
      />
    </section>
  );
}
