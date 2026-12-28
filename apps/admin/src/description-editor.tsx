import { operations } from '@histograph/contracts/panel';
import { useState } from 'react';
import { ApiError, ask } from './api.ts';
import type { ChangeOf } from './change.ts';
import { ChangeForm, DescriptionField } from './change-form.tsx';
import { type Entity, EntityPicker } from './entity-picker.tsx';
import { ErrorMessage, useAction } from './form.tsx';
import t from './i18n/es.json';
import { type Start, useStart } from './start.ts';

interface Props {
  change: ChangeOf<'DescriptionChange'> | null;
  start?: Start;
}
/** What the card of a state, a region, a city or a site says of it. */
export function DescriptionEditor({ change, start }: Props) {
  const [entity, setEntity] = useState<Entity | null>(
    change?.slug ? { slug: change.slug, name: change.name } : null,
  );
  const [description, setDescription] = useState(change?.description ?? '');
  const { busy, error, run } = useAction();
  /** It starts from what the map says, so that only what is wrong has to change. */
  const choose = (chosen: Entity) => {
    setEntity(chosen);
    run(async () => {
      const found = (await ask(operations.Entity, { slug: chosen.slug })).entity;
      setDescription(found?.description ?? '');
    });
  };
  const startError = useStart(start?.entity, choose);

  return (
    <ChangeForm
      change={change}
      label={t.newChanges.descripcion}
      from={0}
      to={0}
      drawn={entity?.slug}
      onSave={async (id, { source, note }) => {
        if (!entity) throw new ApiError('NOT_CHOSEN', 'Nothing chosen');
        const input = { slug: entity.slug, description, source, note };
        const { saveDescriptionChange } = await ask(operations.SaveDescriptionChange, {
          id,
          change: input,
        });
        return saveDescriptionChange.id;
      }}
    >
      <ErrorMessage>{error || startError}</ErrorMessage>
      <EntityPicker
        kinds={['POLITY', 'REGION', 'CITY', 'SITE']}
        label={t.findDescribed}
        entity={entity}
        onChoose={choose}
      />
      <DescriptionField
        value={description}
        // What it says now would replace what someone writes before it arrives.
        disabled={busy}
        onChange={({ target }) => setDescription(target.value)}
      />
      <small>{t.noDescription}</small>
    </ChangeForm>
  );
}
