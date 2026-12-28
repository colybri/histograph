import { operations, type RelationTypesQuery } from '@histograph/contracts/panel';
import { useEffect, useState } from 'react';
import { ApiError, ask } from './api.ts';
import { NoteField, SourceFields, YearsFields } from './change-form.tsx';
import { type Entity, EntityPicker } from './entity-picker.tsx';
import { ErrorMessage, Form, useAction } from './form.tsx';
import t from './i18n/es.json';
import { type Start, useStart } from './start.ts';

/** The links that a region can have with its state, from the closest one. */
const LINKS = ['part_of', 'vassal_of', 'nominal_vassal_of', 'region_held_by'];

/** A region goes to another state, and the API works out everything that changes with it. */
export function TransferPage({ start }: { start: Start }) {
  const [region, setRegion] = useState<Entity | null>(null);
  const [state, setState] = useState<Entity | null>(null);
  const [types, setTypes] = useState<RelationTypesQuery['relationTypes']>([]);
  const [from, setFrom] = useState(1);
  const [to, setTo] = useState(100);
  const { error, run } = useAction();
  const startError = useStart(start.entity, setRegion);
  // Only when the page opens.
  useEffect(() => {
    run(async () => setTypes((await ask(operations.RelationTypes, {})).relationTypes));
  }, []);

  const prepare = async (values: Record<string, string>) => {
    if (!region || !state) throw new ApiError('NOT_BOTH', 'One is missing');
    if (to < from) throw new ApiError('WRONG_YEARS', 'Wrong years');
    const { typeCode = '', sourceTitle = '', sourceUrl = '', locator = '', note = '' } = values;
    const transfer = {
      ...{ region: region.slug, state: state.slug, typeCode, from, to, note },
      source: { title: sourceTitle, url: sourceUrl, locator },
    };
    const { transferRegion } = await ask(operations.TransferRegion, { transfer });
    location.hash = `#/cambios/lote/${transferRegion.id}`;
  };

  return (
    <>
      <p>
        <a href="#/cambios">{t.back}</a>
      </p>
      <h1>{t.newChanges.traspaso}</h1>
      <p>{t.transferHint}</p>
      <ErrorMessage>{error || startError}</ErrorMessage>
      <Form label={t.newChanges.traspaso} submit={t.prepareChanges} onSubmit={prepare}>
        <EntityPicker
          kinds={['REGION']}
          label={t.kinds.REGION.find}
          entity={region}
          onChoose={setRegion}
        />
        <EntityPicker kinds={['POLITY']} label={t.newHolder} entity={state} onChoose={setState} />
        <label className="field">
          {t.newHold}
          <select name="typeCode">
            {LINKS.flatMap((code) => types.filter((type) => type.code === code)).map((type) => (
              <option key={type.code} value={type.code}>
                {type.name}
              </option>
            ))}
          </select>
          <small>{t.newHoldHint}</small>
        </label>
        <YearsFields from={from} to={to} onFrom={setFrom} onTo={setTo} />
        <SourceFields />
        <NoteField />
      </Form>
    </>
  );
}
