import { operations } from '@histograph/contracts/panel';
import { useState } from 'react';
import { ApiError, ask } from './api.ts';
import type { ChangeOf } from './change.ts';
import { ChangeForm } from './change-form.tsx';
import { type Entity, type EntityKind, EntityPicker } from './entity-picker.tsx';
import { ErrorMessage } from './form.tsx';
import t from './i18n/es.json';
import { type Start, useStart } from './start.ts';

const NEXT = {
  state: { isRegion: false, isCulture: false, text: t.kinds.POLITY.name },
  culture: { isRegion: false, isCulture: true, text: t.culture },
  region: { isRegion: true, isCulture: false, text: t.kinds.REGION.name },
};
type Next = keyof typeof NEXT;

/** Whether something is a state, an archaeological culture or a region. */
interface Props {
  change: ChangeOf<'KindChange'> | null;
  start?: Start;
}
export function KindEditor({ change, start }: Props) {
  const [entity, setEntity] = useState<Entity | null>(
    change?.slug ? { slug: change.slug, name: change.name } : null,
  );
  const [next, setNext] = useState<Next>(
    change?.isCulture ? 'culture' : change && !change.isRegion ? 'state' : 'region',
  );
  const choose = (chosen: Entity & { kind: EntityKind }) => {
    setEntity(chosen);
    setNext(chosen.kind === 'POLITY' ? 'region' : 'state');
  };
  const error = useStart(start?.entity, choose);

  return (
    <ChangeForm
      change={change}
      label={t.newChanges.clase}
      from={0}
      to={0}
      sourced={false}
      drawn={`${entity?.slug} ${next}`}
      onSave={async (id, { note }) => {
        if (!entity) throw new ApiError('NOT_CHOSEN', 'Nothing chosen');
        const { isRegion, isCulture } = NEXT[next];
        const input = { slug: entity.slug, isRegion, isCulture, note };
        return (await ask(operations.SaveKindChange, { id, change: input })).saveKindChange.id;
      }}
    >
      <ErrorMessage>{error}</ErrorMessage>
      <EntityPicker
        kinds={['POLITY', 'REGION']}
        label={t.findStateOrRegion}
        hint={t.kindHint}
        entity={entity}
        onChoose={choose}
      />
      <fieldset>
        <legend>{t.willBe}</legend>
        {(Object.keys(NEXT) as Next[]).map((value) => (
          <label key={value} className="choice">
            <input
              type="radio"
              name="kind"
              checked={next === value}
              onChange={() => setNext(value)}
            />
            {NEXT[value].text}
          </label>
        ))}
        <small>{t.cultureHint}</small>
      </fieldset>
    </ChangeForm>
  );
}
