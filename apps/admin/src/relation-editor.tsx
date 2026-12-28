import { operations, type RelationTypesQuery } from '@histograph/contracts/panel';
import { useEffect, useState } from 'react';
import { ApiError, ask } from './api.ts';
import type { ChangeOf } from './change.ts';
import { ChangeForm, useYears, YearsFields } from './change-form.tsx';
import { type Entity, type EntityKind, EntityPicker } from './entity-picker.tsx';
import { ErrorMessage, useAction } from './form.tsx';
import t from './i18n/es.json';
import { type Start, useStart } from './start.ts';

type Kinds = RelationTypesQuery['relationTypes'][number];

/** What it can go from. */
const subjectsOf = ({ subject, regions, sites }: Kinds): EntityKind[] => [
  subject,
  ...(regions ? (['REGION'] as const) : []),
  ...(sites ? (['SITE'] as const) : []),
];

interface Props {
  change: ChangeOf<'RelationChange'> | null;
  start?: Start;
}
export function RelationEditor({ change, start }: Props) {
  const [types, setTypes] = useState<Kinds[]>([]);
  const [type, setType] = useState(change?.typeCode ?? start?.type ?? 'part_of');
  const [holds, setHolds] = useState(change?.holds ?? true);
  const [subject, setSubject] = useState<Entity | null>(
    change?.slug ? { slug: change.slug, name: change.name } : null,
  );
  const [object, setObject] = useState<Entity | null>(
    change?.objectSlug ? { slug: change.objectSlug, name: change.objectName } : null,
  );
  const years = useYears(change, start);
  const { from, to } = years;
  const { error, run } = useAction();
  // Only when the page opens.
  useEffect(() => {
    run(async () => setTypes((await ask(operations.RelationTypes, {})).relationTypes));
  }, []);
  const kinds = types.find((one) => one.code === type);

  /** The ones in which both were on the map. */
  const proposeYears = (...ends: (Entity | null)[]) => {
    const known = ends.filter((end) => end !== null);
    years.propose(
      Math.max(...known.map(({ firstYear }) => firstYear ?? from)),
      Math.min(...known.map(({ lastYear }) => lastYear ?? to)),
    );
  };
  const startError = useStart(start?.entity, (chosen) => {
    setSubject(chosen);
    if (!start?.object) proposeYears(chosen, null);
  });
  const objectError = useStart(start?.object, setObject);

  const changeType = (next: string) => {
    const after = types.find((one) => one.code === next);
    // A city cannot stay where a state goes.
    if (!after || !kinds || subjectsOf(after).join() !== subjectsOf(kinds).join()) setSubject(null);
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
      <ErrorMessage>{error || startError || objectError}</ErrorMessage>
      {kinds && (
        <fieldset>
          <legend>{t.relation}</legend>
          <EntityPicker
            key={`subject ${subjectsOf(kinds)}`}
            kinds={subjectsOf(kinds)}
            label={
              kinds.regions
                ? t.findStateOrRegion
                : kinds.sites
                  ? t.findCityOrSite
                  : t.kinds[kinds.subject].find
            }
            entity={subject}
            onChoose={(chosen) => {
              setSubject(chosen);
              proposeYears(chosen, object);
            }}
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
            onChoose={(chosen) => {
              setObject(chosen);
              proposeYears(subject, chosen);
            }}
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
      <YearsFields
        ref={years.fields}
        from={from}
        to={to}
        onFrom={years.setFrom}
        onTo={years.setTo}
      />
    </ChangeForm>
  );
}
