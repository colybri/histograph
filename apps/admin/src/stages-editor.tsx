import { operations, type StagesQuery } from '@histograph/contracts/panel';
import { useState } from 'react';
import { ApiError, ask } from './api.ts';
import type { ChangeOf } from './change.ts';
import { ChangeForm, DescriptionField } from './change-form.tsx';
import { type Entity, EntityPicker } from './entity-picker.tsx';
import { ErrorMessage, Field, Fold, useAction, YearField } from './form.tsx';
import t from './i18n/es.json';
import { type Start, useStart } from './start.ts';
import { formatPeriod, formatYear } from './years.ts';

/** One of the forms, with a key because they come and go. */
interface Stage {
  key: number;
  name: string;
  englishName: string;
  description: string;
  from: number;
  to: number;
  /** The key of the one that it is inside of. */
  parent: number | null;
}
type Found = NonNullable<StagesQuery['entity']>['stages'];

let lastKey = 0;
function readStages(found: Found): Stage[] {
  const first = lastKey + 1;
  lastKey += found.length;
  return found.map(({ parent, description, ...stage }, i) => ({
    ...{
      ...stage,
      description: description ?? '',
      key: first + i,
      parent: parent === null ? null : first + parent,
    },
  }));
}

interface Props {
  change: ChangeOf<'StagesChange'> | null;
  start?: Start;
}
export function StagesEditor({ change, start }: Props) {
  const [state, setState] = useState<Entity | null>(
    change?.slug ? { slug: change.slug, name: change.name } : null,
  );
  const [stages, setStages] = useState<Stage[]>(() => readStages(change?.stages ?? []));
  /** The years of the state, where a new stage starts from. */
  const [life, setLife] = useState({ from: change?.from ?? 1, to: change?.to ?? 100 });
  const { error, run } = useAction();

  /** It starts from what the state has, because the change replaces all of it. */
  const choose = (chosen: Entity) => {
    setState(chosen);
    run(async () => {
      const { entity } = await ask(operations.Stages, { slug: chosen.slug });
      setStages(readStages(entity?.stages ?? []));
      setLife({ from: entity?.firstYear ?? 1, to: entity?.lastYear ?? 100 });
    });
  };
  const startError = useStart(start?.entity, choose);
  const add = () => {
    const last = stages.filter(({ parent }) => parent === null).map(({ to }) => to);
    // After the last one, if there is room.
    const from = Math.min(Math.max(life.from - 1, ...last) + 1, life.to);
    const fresh = {
      ...{ key: ++lastKey, name: '', englishName: '', description: '' },
      ...{ from, to: life.to, parent: null },
    };
    setStages([...stages, fresh]);
  };
  const edit = (key: number, changed: Partial<Stage>) =>
    setStages((all) => all.map((one) => (one.key === key ? { ...one, ...changed } : one)));
  /** The ones inside it go out to where it was. */
  const remove = ({ key, parent }: Stage) =>
    setStages((all) =>
      all
        .filter((one) => one.key !== key)
        .map((one) => (one.parent === key ? { ...one, parent } : one)),
    );

  return (
    <ChangeForm
      change={change}
      label={t.newChanges.etapas}
      from={0}
      to={0}
      drawn={stages}
      onSave={async (id, { source, note }) => {
        if (!state) throw new ApiError('NOT_CHOSEN', 'Nothing chosen');
        const problem = findProblem(stages);
        if (problem) throw new ApiError(problem, 'The stages do not fit');
        const position = new Map(stages.map(({ key }, i) => [key, i]));
        const input = {
          ...{ slug: state.slug, source, note },
          stages: stages.map(({ key: _, parent, ...stage }) => ({
            ...stage,
            parent: parent === null ? null : (position.get(parent) ?? null),
          })),
        };
        return (await ask(operations.SaveStagesChange, { id, change: input })).saveStagesChange.id;
      }}
    >
      <ErrorMessage>{error || startError}</ErrorMessage>
      <EntityPicker
        kinds={['POLITY']}
        label={t.kinds.POLITY.find}
        entity={state}
        onChoose={choose}
      />
      <p>{t.stagesHint}</p>
      {stages.map((stage, i) => (
        <StageFields
          key={stage.key}
          title={`${t.stage} ${i + 1}`}
          stage={stage}
          // One cannot go inside itself, nor inside what it holds.
          outer={stages.filter((one) => !isInside(stages, one, stage.key))}
          onEdit={(changed) => edit(stage.key, changed)}
          onRemove={() => remove(stage)}
        />
      ))}
      {state && (
        <button type="button" className="secondary" onClick={add}>
          {t.addStage}
        </button>
      )}
    </ChangeForm>
  );
}

/** Whether it is that one, or somewhere inside it. */
function isInside(stages: readonly Stage[], stage: Stage, key: number): boolean {
  if (stage.key === key) return true;
  const parent = stages.find((one) => one.key === stage.parent);
  return parent !== undefined && isInside(stages, parent, key);
}

/** The API checks the same. Here it can be said in the words of the panel. */
function findProblem(stages: readonly Stage[]) {
  for (const [i, { from, to, parent }] of stages.entries()) {
    if (to < from) return 'WRONG_YEARS';
    const outer = stages.find(({ key }) => key === parent);
    if (outer && (from < outer.from || to > outer.to)) return 'STAGE_OUT';
    const level = stages.slice(0, i).filter((one) => one.parent === parent);
    if (level.some((one) => one.from <= to && one.to >= from)) return 'STAGES_OVERLAP';
  }
  return null;
}

interface StageFieldsProps {
  title: string;
  stage: Stage;
  /** Where it can go. */
  outer: Stage[];
  onEdit: (changed: Partial<Stage>) => void;
  onRemove: () => void;
}
function StageFields({ title, stage, outer, onEdit, onRemove }: StageFieldsProps) {
  const { key, name, englishName, description, from, to, parent } = stage;
  return (
    <Fold title={title} summary={name && `${name}, ${formatPeriod(from, to)}`} open={!name}>
      <Field
        label={t.spanishName}
        name={`name${key}`}
        maxLength={200}
        value={name}
        onChange={({ target }) => onEdit({ name: target.value })}
      />
      <Field
        label={t.englishName}
        name={`englishName${key}`}
        maxLength={200}
        value={englishName}
        onChange={({ target }) => onEdit({ englishName: target.value })}
      />
      <div className="pair">
        <YearField label={t.from} value={from} onChange={(year) => onEdit({ from: year })} />
        <YearField label={t.to} value={to} onChange={(year) => onEdit({ to: year })} />
      </div>
      <label className="field">
        {t.insideOf}
        <select
          value={parent ?? ''}
          onChange={({ target }) =>
            onEdit({ parent: target.value === '' ? null : Number(target.value) })
          }
        >
          <option value="">{t.insideNone}</option>
          {outer.map((one) => (
            <option key={one.key} value={one.key}>
              {one.name || t.stage} ({formatYear(one.from)} – {formatYear(one.to)})
            </option>
          ))}
        </select>
      </label>
      <DescriptionField
        name={`description${key}`}
        value={description}
        onChange={({ target }) => onEdit({ description: target.value })}
      />
      <button type="button" className="secondary" onClick={onRemove}>
        {t.removeStage} {title.toLowerCase()}
      </button>
    </Fold>
  );
}
