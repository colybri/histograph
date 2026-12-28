import { type NamesQuery, operations } from '@histograph/contracts/panel';
import { useEffect, useState } from 'react';
import { ApiError, ask } from './api.ts';
import type { ChangeOf } from './change.ts';
import { ChangeForm, YearsFields } from './change-form.tsx';
import { type Entity, EntityPicker } from './entity-picker.tsx';
import { ErrorMessage, Field, useAction } from './form.tsx';
import t from './i18n/es.json';
import { type Start, useStart } from './start.ts';

interface Props {
  change: ChangeOf<'NameChange'> | null;
  start?: Start;
}
export function NameEditor({ change, start }: Props) {
  const [entity, setEntity] = useState<Entity | null>(
    change?.slug ? { slug: change.slug, name: change.name } : null,
  );
  const [current, setCurrent] = useState<NamesQuery['entity']>(null);
  const [from, setFrom] = useState(change?.from ?? 1);
  const [to, setTo] = useState(change?.to ?? 100);
  const [isGeneral, setIsGeneral] = useState(change?.isGeneral ?? false);
  const { error, run } = useAction();

  const read = (slug: string, withYears: boolean) =>
    run(async () => {
      const { entity: found } = await ask(operations.Names, { slug });
      setCurrent(found);
      if (!withYears) return;
      setFrom(found?.firstYear ?? from);
      setTo(found?.lastYear ?? to);
    });
  const choose = (chosen: Entity) => {
    setEntity(chosen);
    // Nearly always it is the name of its whole life that is wrong.
    read(chosen.slug, true);
  };
  const startError = useStart(start?.entity, choose);
  // Only when the page opens.
  useEffect(() => {
    if (change?.slug) read(change.slug, false);
  }, []);

  const hint = (name: string | null | undefined) => (name ? `${t.nowCalled} ${name}` : '');
  return (
    <ChangeForm
      change={change}
      label={t.newChanges.nombre}
      from={from}
      to={to}
      drawn={entity?.slug}
      onSave={async (id, common, { newName = '', newEnglishName = '' }) => {
        if (!entity) throw new ApiError('NOT_CHOSEN', 'Nothing chosen');
        if (!newName.trim() && !newEnglishName.trim()) throw new ApiError('NO_NAME', 'No name');
        const names = { name: newName, englishName: newEnglishName, isGeneral };
        const input = { ...common, slug: entity.slug, ...names };
        return (await ask(operations.SaveNameChange, { id, change: input })).saveNameChange.id;
      }}
    >
      <ErrorMessage>{error || startError}</ErrorMessage>
      <EntityPicker label={t.findAny} entity={entity} onChoose={choose} />
      <fieldset>
        <legend>{t.newNames}</legend>
        <small>{t.newNamesHint}</small>
        <Field
          label={t.spanishName}
          name="newName"
          hint={hint(current?.name)}
          maxLength={200}
          required={false}
          defaultValue={change?.newName ?? ''}
        />
        <Field
          label={t.englishName}
          name="newEnglishName"
          hint={hint(current?.englishName)}
          maxLength={200}
          required={false}
          defaultValue={change?.newEnglishName ?? ''}
        />
      </fieldset>
      <label className="choice">
        <input
          type="checkbox"
          checked={isGeneral}
          onChange={({ target }) => setIsGeneral(target.checked)}
        />
        {t.generalName}
      </label>
      {isGeneral ? (
        <small>{t.generalNameHint}</small>
      ) : (
        <YearsFields from={from} to={to} onFrom={setFrom} onTo={setTo} />
      )}
    </ChangeForm>
  );
}
