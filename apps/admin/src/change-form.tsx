import type { SourceInput } from '@histograph/contracts/panel';
import {
  type ReactNode,
  type Ref,
  type TextareaHTMLAttributes,
  useEffect,
  useRef,
  useState,
} from 'react';
import { flushSync } from 'react-dom';
import { ApiError } from './api.ts';
import { type Change, type ChangeOf, subjectOf } from './change.ts';
import { type Entity, EntityPicker } from './entity-picker.tsx';
import { Field, Fold, Form, YearField } from './form.tsx';
import t from './i18n/es.json';
import { ReviewSection } from './review.tsx';
import type { Start } from './start.ts';
import { useUnsaved } from './unsaved.ts';

export const TILES_URL = import.meta.env.VITE_TILES_URL ?? 'http://localhost:8333/tiles';

interface Common {
  from: number;
  to: number;
  source: SourceInput;
  note: string;
}
interface Props {
  change: Change | null;
  label: string;
  from: number;
  to: number;
  /** What is edited out of the form, such as the map. When it changes, it is no longer saved. */
  drawn?: unknown;
  /** False for what is not a fact, such as a colour. */
  sourced?: boolean;
  /** Returns the id of the change. */
  onSave: (id: string | null, common: Common, values: Record<string, string>) => Promise<string>;
  children: ReactNode;
}

/** What every change has: where it comes from, and that it stays as a draft. */
export function ChangeForm(props: Props) {
  const { change, label, from, to, drawn, sourced = true, onSave, children } = props;
  const readOnly = change !== null && !change.editable;
  const [id, setId] = useState(change?.id ?? null);
  const [saved, setSaved] = useState(false);
  /** What was drawn when it was saved for the last time. */
  const [savedDrawing, setSavedDrawing] = useState(drawn);
  const [typed, setTyped] = useState(false);
  useEffect(() => setSaved(false), [drawn]);
  /** Whether someone has done something here. What the page fills in when it opens is not theirs. */
  const acted = useRef(false);
  useEffect(() => {
    const act = () => {
      acted.current = true;
    };
    addEventListener('pointerdown', act);
    addEventListener('keydown', act);
    return () => {
      removeEventListener('pointerdown', act);
      removeEventListener('keydown', act);
    };
  }, []);
  useEffect(() => {
    if (!acted.current) setSavedDrawing(drawn);
  }, [drawn]);
  const unsaved = typed || drawn !== savedDrawing;
  useUnsaved(unsaved && !readOnly);

  const save = async (values: Record<string, string>) => {
    setSaved(false);
    if (to < from) throw new ApiError('WRONG_YEARS', 'Wrong years');
    const { sourceTitle = '', sourceUrl = '', locator = '', note = '' } = values;
    const source = { title: sourceTitle, url: sourceUrl, locator };
    const savedId = await onSave(id, { from, to, source, note }, values);
    setSaved(true);
    setTyped(false);
    setSavedDrawing(drawn);
    // From now on it is this one that is saved, and the one that opens if the page loads again.
    setId(savedId);
    history.replaceState(history.state, '', `#/cambios/${savedId}`);
  };

  const review = id && <ReviewSection id={id} unsaved={unsaved} />;

  return (
    <div className="change">
      {/* Whoever reviews it wants to know first what it does. */}
      {readOnly && review}
      <Form
        label={label}
        submit={t.saveDraft}
        disabled={readOnly}
        status={saved ? t.draftSaved : unsaved ? t.notSavedYet : ''}
        onSubmit={save}
        onEdit={() => {
          setSaved(false);
          setTyped(true);
        }}
      >
        {readOnly && <p className="message">{t.notEditable}</p>}
        {children}
        {sourced && <SourceFields change={change} />}
        <NoteField change={change} />
      </Form>
      {!readOnly && review}
    </div>
  );
}

type Saved = { change?: Change | null };
export const SourceFields = ({ change }: Saved) => (
  <fieldset>
    <legend>{t.source}</legend>
    <Field
      label={t.sourceTitle}
      name="sourceTitle"
      hint={t.sourceTitleHint}
      maxLength={300}
      defaultValue={change?.sourceTitle}
    />
    <Fold
      title={t.sourceDetails}
      summary={[change?.locator, change?.sourceUrl].filter(Boolean).join(', ')}
    >
      <Field
        label={t.sourceUrl}
        name="sourceUrl"
        type="url"
        maxLength={2000}
        required={false}
        defaultValue={change?.sourceUrl ?? ''}
      />
      <Field
        label={t.locator}
        name="locator"
        maxLength={300}
        required={false}
        defaultValue={change?.locator}
      />
    </Fold>
  </fieldset>
);
export const NoteField = ({ change }: Saved) => (
  <Fold title={t.noteTitle} summary={change?.note}>
    <label className="field">
      {t.note}
      <textarea name="note" rows={3} maxLength={2000} defaultValue={change?.note} />
    </label>
  </Fold>
);

interface EntityFieldsProps {
  kind: 'POLITY' | 'REGION' | 'CITY' | 'SITE';
  change: ChangeOf<'StateChange' | 'CityChange'> | null;
  isNew: boolean;
  onNew: (isNew: boolean) => void;
  entity: Entity | null;
  onChoose: (entity: Entity) => void;
}
/** One that is on the map, or a new one. */
export function EntityFields(props: EntityFieldsProps) {
  const { kind, change, isNew, onNew, entity, onChoose } = props;
  const texts = t.kinds[kind];
  return (
    <fieldset>
      <legend>{texts.which}</legend>
      {[false, true].map((value) => (
        <label key={String(value)} className="choice">
          <input
            type="radio"
            name="isNew"
            checked={isNew === value}
            onChange={() => onNew(value)}
          />
          {value ? texts.new : texts.existing}
        </label>
      ))}
      {isNew ? (
        <>
          <Field
            label={t.spanishName}
            name="name"
            maxLength={200}
            defaultValue={change && !subjectOf(change) ? change.name : ''}
          />
          <Field
            label={t.englishName}
            name="englishName"
            maxLength={200}
            defaultValue={change?.englishName ?? ''}
          />
          <Field
            label={t.wikidataId}
            name="wikidataId"
            hint={t.wikidataHint}
            pattern="Q[1-9][0-9]*"
            required={false}
            defaultValue={change?.wikidataId ?? ''}
          />
          {kind === 'POLITY' && (
            <>
              <label className="choice">
                <input
                  type="checkbox"
                  name="isCulture"
                  defaultChecked={change?.__typename === 'StateChange' && change.isCulture}
                />
                {t.isCulture}
              </label>
              <small>{t.cultureHint}</small>
            </>
          )}
          <DescriptionField name="description" defaultValue={change?.newDescription ?? ''} />
        </>
      ) : (
        <EntityPicker
          kinds={[kind]}
          label={texts.find}
          hint={texts.orPress}
          entity={entity}
          onChoose={onChoose}
        />
      )}
    </fieldset>
  );
}

type DescriptionProps = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'rows' | 'maxLength'>;
export const DescriptionField = (props: DescriptionProps) => (
  <label className="field">
    {t.description}
    <textarea rows={4} maxLength={4000} {...props} />
    <small>{t.descriptionHint}</small>
  </label>
);

/** Which one changes: its slug or, if it is a new one, its names. */
export function readEntity(
  isNew: boolean,
  entity: Entity | null,
  { name = '', englishName = '', wikidataId = '', description = '' }: Record<string, string>,
) {
  if (isNew) return { slug: null, fresh: { name, englishName, wikidataId, description } };
  if (!entity) throw new ApiError('NOT_CHOSEN', 'Nothing chosen');
  return { slug: entity.slug, fresh: null };
}

/** The years of a change. What someone writes is never replaced by what the panel proposes. */
export function useYears(change: Change | null, start: Start = {}) {
  const [years, setYears] = useState({
    from: change?.from ?? start.from ?? 1,
    to: change?.to ?? start.to ?? 100,
  });
  // Not a state: the panel can propose some after someone has written others while it was asking.
  const touched = useRef(change !== null || start.from !== undefined);
  const fields = useRef<HTMLFieldSetElement>(null);
  const write = (part: Partial<typeof years>) => {
    touched.current = true;
    setYears((all) => ({ ...all, ...part }));
  };
  return {
    ...years,
    /** Where they are written. */
    fields,
    setFrom: (from: number) => write({ from }),
    setTo: (to: number) => write({ to }),
    propose: (from: number, to: number) => {
      // Whoever is in one of them is about to write, and it would change under their hands.
      const writing = fields.current?.contains(document.activeElement);
      // At once: if it waited for its turn, someone could be writing by then.
      if (!touched.current && !writing && from <= to) flushSync(() => setYears({ from, to }));
    },
  };
}

interface YearsFieldsProps {
  from: number;
  to: number;
  onFrom: (year: number) => void;
  onTo: (year: number) => void;
  ref?: Ref<HTMLFieldSetElement>;
}
export function YearsFields({ from, to, onFrom, onTo, ref }: YearsFieldsProps) {
  return (
    <fieldset ref={ref}>
      <legend>{t.when}</legend>
      <div className="pair">
        <YearField label={t.from} value={from} onChange={onFrom} />
        <YearField label={t.to} value={to} onChange={onTo} />
      </div>
    </fieldset>
  );
}

interface ToolsProps<Tool extends string> {
  /** With the name of each one. */
  tools: Partial<Record<Tool, string>>;
  tool: Tool;
  onTool: (tool: Tool) => void;
}
/** What pressing the map does. */
export function Tools<Tool extends string>({ tools, tool, onTool }: ToolsProps<Tool>) {
  return (
    <fieldset className="tools">
      <legend>{t.tool}</legend>
      {(Object.keys(tools) as Tool[]).map((value) => (
        <label key={value} className="choice">
          <input type="radio" name="tool" checked={tool === value} onChange={() => onTool(value)} />
          {tools[value]}
        </label>
      ))}
    </fieldset>
  );
}
