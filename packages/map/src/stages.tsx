import type { StateCardQuery } from '@histograph/contracts';
import { Citations } from './citations.tsx';
import { formatPeriod, t } from './text.ts';

export type Stage = NonNullable<StateCardQuery['entity']>['stages'][number];

interface Props {
  stages: readonly Stage[];
  year: number;
  /** Goes to the first year of a stage. */
  onGo: (year: number) => void;
}
/** The history of a state in stages, some inside others, with the ones of this year marked. */
export function Stages({ stages, year, onGo }: Props) {
  const citations = stages.flatMap(({ citation }) => citation ?? []);
  const seen = new Set<string>();
  return (
    <>
      <Level stages={stages} parent={null} year={year} onGo={onGo} />
      <details>
        <summary>{t.stagesSource}</summary>
        <Citations
          citations={citations.filter(({ title, locator }) => {
            const key = title + locator;
            return !seen.has(key) && seen.add(key);
          })}
        />
      </details>
    </>
  );
}

function Level({ stages, parent, year, onGo }: Props & { parent: number | null }) {
  const own = inside(stages, parent);
  if (!own.length) return null;
  return (
    <ol className="atlas-stages">
      {own.map(({ name, from, to, position, description }) => (
        <li key={position} aria-current={from <= year && to >= year ? 'true' : undefined}>
          <button type="button" className="atlas-link" onClick={() => onGo(from)}>
            {name}
          </button>
          , {formatPeriod(from, to)}
          {description && <p className="atlas-description">{description}</p>}
          <Level stages={stages} parent={position} year={year} onGo={onGo} />
        </li>
      ))}
    </ol>
  );
}

/** The ones directly inside another, or inside none, in order of time. */
const inside = (stages: readonly Stage[], parent: number | null) =>
  stages
    .map((stage, position) => ({ ...stage, position }))
    .filter((stage) => stage.parent === parent)
    .sort((a, b) => a.from - b.from);

/** The names of the ones of a year, from the widest one to the closest. */
export function stagesIn(stages: readonly Stage[], year: number): string[] {
  const names: string[] = [];
  for (let parent: number | null = null; ; ) {
    const next: (Stage & { position: number }) | undefined = inside(stages, parent).find(
      ({ from, to }) => from <= year && to >= year,
    );
    if (!next) return names;
    names.push(next.name);
    parent = next.position;
  }
}
