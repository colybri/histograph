import {
  operations,
  type ResourceKind,
  type ResourceQuery,
  type ResourcesQuery,
} from '@histograph/contracts/panel';
import { useEffect, useMemo, useState } from 'react';
import { ApiError, ask } from './api.ts';
import type { ChangeOf } from './change.ts';
import { ChangeForm } from './change-form.tsx';
import { EntityPicker } from './entity-picker.tsx';
import { ErrorMessage, Field, Fold, useAction } from './form.tsx';
import t from './i18n/es.json';
import { SomeYears, type Years } from './some-years.tsx';
import { type Start, useStart } from './start.ts';
import { formatPeriod, languageName } from './years.ts';

const KINDS: ResourceKind[] = ['VIDEO', 'ARTICLE', 'MONOGRAPH', 'RECONSTRUCTION'];
/** The ones that are offered. A program can send any other. */
const LANGUAGES = ['es', 'ca', 'gl', 'eu', 'pt', 'en', 'fr', 'it', 'de', 'nl', 'el', 'la', 'ar'];

type Found = NonNullable<ResourceQuery['resource']>;
/** What is written, as the fields have it. */
const TEXTS = [
  ...(['title', 'url', 'authors', 'year', 'language', 'publisher'] as const),
  ...(['minutes', 'doi', 'isbn', 'licence', 'position'] as const),
];
type Texts = Record<(typeof TEXTS)[number], string>;
interface Form {
  kind: ResourceKind;
  texts: Texts;
  /** Nothing if it is about all the ones of its cards. */
  years: Years | null;
  cards: Found['entities'];
}

const readForm = (found: Found | null): Form => ({
  kind: found?.kind ?? 'VIDEO',
  texts: Object.fromEntries(TEXTS.map((name) => [name, String(found?.[name] ?? '')])) as Texts,
  years:
    found && found.from !== null && found.to !== null ? { from: found.from, to: found.to } : null,
  cards: found?.entities ?? [],
});
const toNumber = (text: string) => (text.trim() ? Number(text) : null);

interface Props {
  change: ChangeOf<'ResourceChange'> | null;
  start?: Start;
}
/** A video, an article, a monograph or a 3D reconstruction, and the cards that have it. */
export function ResourceEditor({ change, start }: Props) {
  const [resources, setResources] = useState<ResourcesQuery['resources']>([]);
  /** Nothing for a new one. */
  const [slug, setSlug] = useState(change?.slug ?? '');
  const [holds, setHolds] = useState(change?.holds ?? true);
  const [form, setForm] = useState(() => readForm(change?.proposed ?? null));
  const { busy, error, run } = useAction();
  const { kind, texts, years, cards } = form;
  const drawn = useMemo(() => ({ slug, cards, years }), [slug, cards, years]);

  const addCard = ({ slug, name }: Found['entities'][number]) =>
    setForm((all) =>
      all.cards.some((one) => one.slug === slug)
        ? all
        : { ...all, cards: [...all.cards, { slug, name }] },
    );
  /** It starts from what the map has, so that only what is wrong has to change. */
  const read = async (chosen: string) => {
    const { resource } = await ask(operations.Resource, { slug: chosen });
    if (resource) setForm(readForm(resource));
  };
  const choose = (chosen: string) => {
    setSlug(chosen);
    if (chosen) run(() => read(chosen));
    else setHolds(true);
  };
  // Only when the page opens.
  useEffect(() => {
    run(async () => {
      setResources((await ask(operations.Resources, {})).resources);
      if (!start?.resource) return;
      setSlug(start.resource);
      await read(start.resource);
    });
  }, []);
  // The one that it comes from is already among the cards of an existing one.
  const startError = useStart(start?.resource ? undefined : start?.entity, addCard);

  const field = (name: keyof Texts) => ({
    name,
    value: texts[name],
    // What the map says would replace what someone writes before it arrives.
    disabled: busy,
    onChange: ({ target }: { target: { value: string } }) =>
      setForm((all) => ({ ...all, texts: { ...all.texts, [name]: target.value } })),
  });
  const optional = (name: keyof Texts) => ({ ...field(name), required: false });
  const number = { type: 'number', min: 1 };
  const languages = LANGUAGES.includes(texts.language) || !texts.language;

  return (
    <ChangeForm
      change={change}
      label={t.newChanges.recurso}
      from={0}
      to={0}
      drawn={drawn}
      sourced={false}
      onSave={async (id, { note }) => {
        if (!cards.length) throw new ApiError('NO_CARDS', 'No cards');
        if (years && years.to < years.from) throw new ApiError('WRONG_YEARS', 'Wrong years');
        const { year, minutes, position, doi, isbn, licence, ...rest } = texts;
        const input = {
          ...{ ...rest, kind, holds, note, slug: slug || null },
          ...{ year: toNumber(year), position: toNumber(position) },
          minutes: kind === 'VIDEO' ? toNumber(minutes) : null,
          doi: kind === 'ARTICLE' ? doi : null,
          isbn: kind === 'MONOGRAPH' ? isbn : null,
          licence: kind === 'RECONSTRUCTION' ? licence : null,
          ...{ from: years?.from ?? null, to: years?.to ?? null },
          entities: cards.map((card) => card.slug),
        };
        const saved = await ask(operations.SaveResourceChange, { id, change: input });
        return saved.saveResourceChange.id;
      }}
    >
      <ErrorMessage>{error || startError}</ErrorMessage>
      <fieldset>
        <legend>{t.whichResource}</legend>
        <label className="field">
          {t.resourceToChange}
          <select value={slug} disabled={busy} onChange={({ target }) => choose(target.value)}>
            <option value="">{t.newResource}</option>
            {/* The one of an old change may no longer be on the map. */}
            {change?.slug && !resources.some((one) => one.slug === change.slug) && (
              <option value={change.slug}>{change.name}</option>
            )}
            {resources.map((one) => (
              <option key={one.slug} value={one.slug ?? ''}>
                {`${one.title} (${[t.resourceKinds[one.kind].toLowerCase(), one.year].filter(Boolean).join(', ')})`}
              </option>
            ))}
          </select>
        </label>
        {slug &&
          [true, false].map((value) => (
            <label key={String(value)} className="choice">
              <input
                type="radio"
                name="holds"
                checked={holds === value}
                onChange={() => setHolds(value)}
              />
              {value ? t.resourceStays : t.resourceGoes}
            </label>
          ))}
        <label className="field">
          {t.resourceKind}
          <select
            value={kind}
            disabled={busy}
            onChange={({ target }) =>
              setForm((all) => ({ ...all, kind: target.value as ResourceKind }))
            }
          >
            {KINDS.map((value) => (
              <option key={value} value={value}>
                {t.resourceKinds[value]}
              </option>
            ))}
          </select>
        </label>
        <Field
          label={t.resourceTitle}
          hint={t.resourceTitleHint}
          maxLength={300}
          {...field('title')}
        />
        <Field
          label={kind === 'VIDEO' || kind === 'RECONSTRUCTION' ? t.webAddress : t.sourceUrl}
          hint={kind === 'ARTICLE' ? t.articleUrlHint : undefined}
          type="url"
          maxLength={2000}
          {...field('url')}
          required={kind === 'VIDEO' || kind === 'RECONSTRUCTION'}
        />
      </fieldset>
      <fieldset>
        <legend>{t.resourceCards}</legend>
        <EntityPicker
          kinds={['POLITY', 'REGION', 'CITY', 'SITE']}
          label={t.addCard}
          hint={t.resourceCardsHint}
          entity={null}
          onChoose={addCard}
        />
        {cards.map((card) => (
          <p key={card.slug} className="choice">
            <strong>{card.name}</strong>
            <button
              type="button"
              className="secondary"
              aria-label={`${t.remove} ${card.name}`}
              onClick={() =>
                setForm((all) => ({
                  ...all,
                  cards: all.cards.filter((one) => one.slug !== card.slug),
                }))
              }
            >
              {t.remove}
            </button>
          </p>
        ))}
      </fieldset>
      <fieldset>
        <legend>{t.resourceDetails}</legend>
        <Field
          label={t.resourceAuthors}
          hint={t.resourceAuthorsHint}
          maxLength={300}
          {...optional('authors')}
        />
        <Field label={t.publishers[kind]} maxLength={300} {...optional('publisher')} />
        {kind === 'VIDEO' && (
          <Field label={t.resourceMinutes} max={10_000} {...number} {...optional('minutes')} />
        )}
        {kind === 'ARTICLE' && (
          <Field label={t.doi} hint={t.doiHint} maxLength={200} {...optional('doi')} />
        )}
        {kind === 'MONOGRAPH' && (
          <Field label={t.isbn} hint={t.isbnHint} maxLength={30} {...optional('isbn')} />
        )}
        {kind === 'RECONSTRUCTION' && (
          <Field label={t.licence} hint={t.licenceHint} maxLength={300} {...optional('licence')} />
        )}
        <div className="pair">
          <Field
            label={t.publicationYear}
            max={new Date().getFullYear() + 1}
            {...number}
            {...optional('year')}
          />
          <label className="field">
            {t.optionalLanguage}
            <select {...field('language')}>
              <option value="">{t.unknownLanguage}</option>
              {[...(languages ? [] : [texts.language]), ...LANGUAGES].map((code) => (
                <option key={code} value={code}>
                  {languageName(code)}
                </option>
              ))}
            </select>
          </label>
        </div>
      </fieldset>
      <Fold
        title={t.resourceYears}
        summary={years ? formatPeriod(years.from, years.to) : t.allCardYears}
      >
        <SomeYears
          label={t.allCardYears}
          years={years}
          whole={{ from: 1, to: 100 }}
          onYears={(next) => setForm((all) => ({ ...all, years: next }))}
        />
      </Fold>
      <Fold title={t.resourcePosition} summary={texts.position}>
        <Field
          label={t.resourcePositionLabel}
          hint={t.resourcePositionHint}
          max={1000}
          {...number}
          {...optional('position')}
        />
      </Fold>
    </ChangeForm>
  );
}
