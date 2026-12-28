import { operations } from '@histograph/contracts/panel';
import { useState } from 'react';
import { ApiError, ask } from './api.ts';
import type { ChangeOf } from './change.ts';
import { ChangeForm } from './change-form.tsx';
import { type Entity, type EntityKind, EntityPicker } from './entity-picker.tsx';
import { ErrorMessage } from './form.tsx';
import t from './i18n/es.json';
import { type Start, useStart } from './start.ts';

/** Turns a state into a region, or the other way round: whatever the chosen one is not. */
interface Props {
  change: ChangeOf<'KindChange'> | null;
  start?: Start;
}
export function KindEditor({ change, start }: Props) {
  const [entity, setEntity] = useState<Entity | null>(
    change?.slug ? { slug: change.slug, name: change.name } : null,
  );
  const [isRegion, setIsRegion] = useState(change?.isRegion ?? true);
  const choose = (chosen: Entity & { kind: EntityKind }) => {
    setEntity(chosen);
    setIsRegion(chosen.kind === 'POLITY');
  };
  const error = useStart(start?.entity, choose);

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
      <ErrorMessage>{error}</ErrorMessage>
      <EntityPicker
        kinds={['POLITY', 'REGION']}
        label={t.findStateOrRegion}
        hint={t.kindHint}
        entity={entity}
        onChoose={choose}
      />
      {entity && <p role="status">{isRegion ? t.willBeRegion : t.willBeState}</p>}
    </ChangeForm>
  );
}
