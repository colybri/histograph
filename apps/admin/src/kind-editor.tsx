import { operations } from '@histograph/contracts/panel';
import { useState } from 'react';
import { ApiError, ask } from './api.ts';
import { ChangeForm, type ChangeOf } from './change-form.tsx';
import { type Entity, EntityPicker } from './entity-picker.tsx';
import t from './i18n/es.json';

/** Turns a state into a region, or the other way round: whatever the chosen one is not. */
export function KindEditor({ change }: { change: ChangeOf<'KindChange'> | null }) {
  const [entity, setEntity] = useState<Entity | null>(
    change?.slug ? { slug: change.slug, name: change.name } : null,
  );
  const [isRegion, setIsRegion] = useState(change?.isRegion ?? true);

  return (
    <ChangeForm
      change={change}
      label={t.newChanges.clase}
      from={0}
      to={0}
      sourced={false}
      drawn={entity?.slug}
      onSave={async (id, { note }) => {
        if (!entity) throw new ApiError('NOT_CHOSEN', 'Nothing chosen');
        const input = { slug: entity.slug, isRegion, note };
        return (await ask(operations.SaveKindChange, { id, change: input })).saveKindChange.id;
      }}
    >
      <EntityPicker
        kinds={['POLITY', 'REGION']}
        label={t.findStateOrRegion}
        hint={t.kindHint}
        entity={entity}
        onChoose={(chosen) => {
          setEntity(chosen);
          setIsRegion(chosen.kind === 'POLITY');
        }}
      />
      {entity && <p role="status">{isRegion ? t.willBeRegion : t.willBeState}</p>}
    </ChangeForm>
  );
}
