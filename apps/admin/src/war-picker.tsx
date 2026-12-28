import { operations, type WarsQuery } from '@histograph/contracts/panel';
import { useEffect, useState } from 'react';
import { ask } from './api.ts';
import type { Entity } from './entity-picker.tsx';
import { useAction } from './form.tsx';
import t from './i18n/es.json';
import { formatYear } from './years.ts';

export type Wars = WarsQuery['wars'];

export function useWars() {
  const [wars, setWars] = useState<Wars>([]);
  const { error, run } = useAction();
  // Only when the page opens.
  useEffect(() => {
    run(async () => setWars((await ask(operations.Wars, {})).wars));
  }, []);
  return { wars, error };
}

/** Says when something is out of the years of its war. It can still be saved. */
export function WarDates({
  wars,
  war,
  from,
  to,
}: {
  wars: Wars;
  war: Entity | null;
  from: number;
  to: number;
}) {
  const found = wars.find(({ slug }) => slug === war?.slug);
  if (!found || (found.first.year <= from && to <= found.last.year)) return null;
  const years = `${formatYear(found.first.year)} – ${formatYear(found.last.year)}`;
  return <output className="warning">{t.outOfWar.replace('{years}', years)}</output>;
}

interface Props {
  label: string;
  /** What the first option says: that there is none, or a new one. */
  none: string;
  wars: Wars;
  war: Entity | null;
  onChoose: (war: Entity | null) => void;
}
export const WarPicker = ({ label, none, wars, war, onChoose }: Props) => (
  <label className="field">
    {label}
    <select
      value={war?.slug ?? ''}
      onChange={({ target }) => {
        const chosen = wars.find(({ slug }) => slug === target.value);
        onChoose(chosen ? { slug: chosen.slug, name: chosen.name } : null);
      }}
    >
      <option value="">{none}</option>
      {/* The one of an old change may no longer be on the map. */}
      {war && !wars.some(({ slug }) => slug === war.slug) && (
        <option value={war.slug}>{war.name}</option>
      )}
      {wars.map(({ slug, name, kind, first, last }) => (
        <option key={slug} value={slug}>
          {`${name} (${t.warKinds[kind].toLowerCase()}, ${formatYear(first.year)} – ${formatYear(last.year)})`}
        </option>
      ))}
    </select>
  </label>
);
