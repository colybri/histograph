import { operations } from '@histograph/contracts/panel';
import { useState } from 'react';
import { ApiError, ask } from './api.ts';
import type { ChangeOf } from './change.ts';
import { ChangeForm, NoteField, SourceFields } from './change-form.tsx';
import { type Entity, EntityPicker } from './entity-picker.tsx';
import { ErrorMessage, Form } from './form.tsx';
import t from './i18n/es.json';
import { type Start, useStart } from './start.ts';

/** Several states become one, and the API works out its stages. */
export function MergePage({ start }: { start: Start }) {
  const [state, setState] = useState<Entity | null>(null);
  const [others, setOthers] = useState<Entity[]>([]);

  const error = useStart(start.entity, setState);

  const prepare = async (values: Record<string, string>) => {
    if (!state || !others.length) throw new ApiError('NOT_SEVERAL', 'One is missing');
    if (others.some(({ slug }) => slug === state.slug)) {
      throw new ApiError('MERGED_WITH_ITSELF', 'The one that stays is among the others');
    }
    const { sourceTitle = '', sourceUrl = '', locator = '', note = '' } = values;
    const source = { title: sourceTitle, url: sourceUrl, locator };
    const merge = { state: state.slug, others: others.map(({ slug }) => slug), source, note };
    const { mergeStates } = await ask(operations.MergeStates, { merge });
    location.hash = `#/cambios/lote/${mergeStates.id}`;
  };

  return (
    <>
      <p>
        <a href="#/cambios">{t.back}</a>
      </p>
      <h1>{t.newChanges.union}</h1>
      <p>{t.mergeHint}</p>
      <ErrorMessage>{error}</ErrorMessage>
      <Form label={t.newChanges.union} submit={t.prepareChanges} onSubmit={prepare}>
        <EntityPicker kinds={['POLITY']} label={t.mergeInto} entity={state} onChoose={setState} />
        <EntityPicker
          kinds={['POLITY']}
          label={t.mergeOthers}
          entity={null}
          onChoose={(chosen) =>
            setOthers((all) => [...all.filter(({ slug }) => slug !== chosen.slug), chosen])
          }
        />
        {others.length > 0 && (
          <ul className="found" aria-label={t.mergedOnes}>
            {others.map(({ slug, name }) => (
              <li key={slug}>
                <button
                  type="button"
                  className="secondary"
                  onClick={() => setOthers((all) => all.filter((one) => one.slug !== slug))}
                >
                  {name} <small>{t.leaveOut}</small>
                </button>
              </li>
            ))}
          </ul>
        )}
        <SourceFields />
        <NoteField />
      </Form>
    </>
  );
}

/** One of the merges that were prepared together. */
export function MergeEditor({ change }: { change: ChangeOf<'MergeChange'> }) {
  const [entity, setEntity] = useState<Entity | null>(
    change.slug ? { slug: change.slug, name: change.name } : null,
  );
  const [into, setInto] = useState<Entity | null>(
    change.intoSlug ? { slug: change.intoSlug, name: change.intoName } : null,
  );
  return (
    <ChangeForm
      change={change}
      label={t.newChanges.union}
      from={0}
      to={0}
      drawn={`${entity?.slug} ${into?.slug}`}
      onSave={async (id, { source, note }) => {
        if (!entity || !into) throw new ApiError('NOT_SEVERAL', 'One is missing');
        const input = { slug: entity.slug, into: into.slug, source, note };
        return (await ask(operations.SaveMergeChange, { id, change: input })).saveMergeChange.id;
      }}
    >
      <EntityPicker
        kinds={['POLITY', 'REGION']}
        label={t.mergeLeaves}
        entity={entity}
        onChoose={setEntity}
      />
      <EntityPicker
        kinds={['POLITY', 'REGION']}
        label={t.mergeInto}
        entity={into}
        onChoose={setInto}
      />
    </ChangeForm>
  );
}
