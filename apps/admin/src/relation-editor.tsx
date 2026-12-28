import { operations, type RelationTypesQuery } from '@histograph/contracts/panel';
import { useEffect, useState } from 'react';
import { ApiError, ask } from './api.ts';
import { ChangeForm, type ChangeOf, YearsFields } from './change-form.tsx';
import { type Entity, EntityPicker } from './entity-picker.tsx';
import { ErrorMessage, useAction } from './form.tsx';
import t from './i18n/es.json';

type Kinds = RelationTypesQuery['relationTypes'][number];

export function RelationEditor({ change }: { change: ChangeOf<'RelationChange'> | null }) {
  const [types, setTypes] = useState<Kinds[]>([]);
  const [type, setType] = useState(change?.typeCode ?? 'part_of');
  const [holds, setHolds] = useState(change?.holds ?? true);
  const [subject, setSubject] = useState<Entity | null>(
    change?.slug ? { slug: change.slug, name: change.name } : null,
  );
  const [object, setObject] = useState<Entity | null>(
    change?.objectSlug ? { slug: change.objectSlug, name: change.objectName } : null,
  );
  const [from, setFrom] = useState(change?.from ?? 1);
  const [to, setTo] = useState(change?.to ?? 100);
  const { error, run } = useAction();
  // Only when the page opens.
  useEffect(() => {
    run(async () => setTypes((await ask(operations.RelationTypes, {})).relationTypes));
  }, []);
  const kinds = types.find((one) => one.code === type);

  const changeType = (next: string) => {
    const after = types.find((one) => one.code === next);
    // A city cannot stay where a state goes.
    if (after?.subject !== kinds?.subject || after?.regions !== kinds?.regions) setSubject(null);
    if (after?.object !== kinds?.object) setObject(null);
    setType(next);
  };

  return (
    <ChangeForm
      change={change}
      label={t.newChanges.relacion}
      from={from}
      to={to}
      drawn={`${subject?.slug} ${object?.slug}`}
      onSave={async (id, common) => {
        if (!subject || !object) throw new ApiError('NOT_BOTH', 'One is missing');
        const ends = { subject: subject.slug, object: object.slug };
        const input = { ...common, ...ends, type: null, typeCode: type, holds };
        const { saveRelationChange } = await ask(operations.SaveRelationChange, {
          id,
          change: input,
        });
        return saveRelationChange.id;
      }}
    >
      <ErrorMessage>{error}</ErrorMessage>
      {kinds && (
        <fieldset>
          <legend>{t.relation}</legend>
          <EntityPicker
            key={`subject ${kinds.subject} ${kinds.regions}`}
            kinds={kinds.regions ? [kinds.subject, 'REGION'] : [kinds.subject]}
            label={kinds.regions ? t.findStateOrRegion : t.kinds[kinds.subject].find}
            entity={subject}
            onChoose={setSubject}
          />
          <label className="field">
            {t.relationType}
            <select value={type} onChange={({ target }) => changeType(target.value)}>
              {types.map((one) => (
                <option key={one.code} value={one.code}>
                  {one.name}
                </option>
              ))}
            </select>
          </label>
          {type === 'located_in' && <small>{t.oneState}</small>}
          <EntityPicker
            key={`object ${kinds.object}`}
            kinds={[kinds.object]}
            label={`${kinds.name} (${t.kinds[kinds.object].name.toLowerCase()})`}
            entity={object}
            onChoose={setObject}
          />
          {[true, false].map((value) => (
            <label key={String(value)} className="choice">
              <input
                type="radio"
                name="holds"
                checked={holds === value}
                onChange={() => setHolds(value)}
              />
              {value ? t.holds : t.doesNotHold}
            </label>
          ))}
        </fieldset>
      )}
      <YearsFields from={from} to={to} onFrom={setFrom} onTo={setTo} />
    </ChangeForm>
  );
}
