import { type EntityCardQuery, operations } from '@histograph/contracts/panel';
import { colourOf } from '@histograph/map/editor';
import { type ReactNode, useEffect, useState } from 'react';
import { ask } from './api.ts';
import { type Change, ChangeTable } from './change-table.tsx';
import { ErrorMessage, useAction } from './form.tsx';
import t from './i18n/es.json';
import { usePages } from './pages.ts';
import { linkToChange, type Start } from './start.ts';
import { Table } from './table.tsx';
import { formatPeriod, formatPoint } from './years.ts';

type Card = NonNullable<EntityCardQuery['entity']>;

const CHANGES_PAGE = 10;
const areas = new Intl.NumberFormat('es', { maximumFractionDigits: 0 });

/** All that the map knows of a state, a region, a city or a site, and the way to change each thing. */
export default function EntityCard({ slug, canEdit }: { slug: string; canEdit: boolean }) {
  const [card, setCard] = useState<Card | null>();
  const { error, run } = useAction();
  // The page has another key for each one.
  useEffect(
    () => void run(async () => setCard((await ask(operations.EntityCard, { slug })).entity)),
    [],
  );
  return (
    <>
      <p>
        <a href="#/">{t.findAnother}</a>
      </p>
      <h1>{card?.name ?? t.card}</h1>
      <ErrorMessage>{error || (card === null ? t.cardNotFound : '')}</ErrorMessage>
      {card === undefined && !error && <p>{t.loading}</p>}
      {card && <Sections card={card} canEdit={canEdit && card.kind !== 'GROUP'} />}
    </>
  );
}

function Sections({ card, canEdit }: { card: Card; canEdit: boolean }) {
  const { slug, kind, firstYear, lastYear, colour, stages, territories, relations } = card;
  const isState = kind === 'POLITY';
  const isSite = kind === 'SITE';
  const isPlace = isSite || kind === 'CITY';
  /** Nothing for whoever cannot use it. */
  const link = (page: keyof typeof t.newChanges, text: string, start: Start = {}, about = '') =>
    canEdit && (
      <a
        className="button secondary"
        href={linkToChange(page, { card: slug, entity: slug, ...start })}
        aria-label={about ? `${text}: ${about}` : undefined}
      >
        {text}
      </a>
    );
  const titles = [
    t.descriptionTitle,
    t.names,
    ...(isState ? [t.stages] : []),
    isPlace ? t.place : t.bordersTitle,
    ...(isState && colour ? [t.colour] : []),
    t.relations,
    t.resources,
    t.changes,
  ];
  return (
    <>
      <p>
        {card.isCulture ? t.culture : t.kinds[kind].name}
        {firstYear !== null && lastYear !== null && `, ${formatPeriod(firstYear, lastYear)}`}.{' '}
        {t.identifier}: <code>{slug}</code>
        {card.wikidataId && (
          <>
            . Wikidata:{' '}
            <a href={`https://www.wikidata.org/wiki/${card.wikidataId}`}>{card.wikidataId}</a>
          </>
        )}
      </p>
      {canEdit && !isPlace && (
        <nav className="actions" aria-label={t.wholeCard}>
          {link('clase', t.changeKind)}
          {isState ? link('union', t.mergeWithOthers) : link('traspaso', t.passToAnother)}
        </nav>
      )}

      <Parts titles={titles} />

      <Section title={t.descriptionTitle} action={link('descripcion', t.newChanges.descripcion)}>
        {card.description ? <p className="description">{card.description}</p> : <p>{t.noneYet}</p>}
      </Section>

      <Section title={t.names} action={link('nombre', t.newChanges.nombre)}>
        <Table
          columns={[t.name, t.language, t.years]}
          rows={card.names.map(({ name, language, from, to }) => [
            name,
            t.languages[language as keyof typeof t.languages],
            formatPeriod(from, to),
          ])}
        />
        <p>
          {t.cardName} <strong>{card.name}</strong>
          {card.englishName && ` / ${card.englishName}`}.
        </p>
      </Section>

      {isState && (
        <Section title={t.stages} action={link('etapas', t.editStages)}>
          <Table
            columns={[t.stage, t.years, t.insideOf]}
            rows={stages.map(({ name, from, to, parent }) => [
              name,
              formatPeriod(from, to),
              parent === null ? '' : stages[parent]?.name,
            ])}
          />
        </Section>
      )}

      {isPlace ? (
        <Section title={t.place} action={link(isSite ? 'yacimiento' : 'ciudad', t.editPlace)}>
          {card.city && (
            <p>
              {formatPoint(card.city)}. {t.sinces[card.city.since]}.
            </p>
          )}
        </Section>
      ) : (
        <Section title={t.bordersTitle} action={link(isState ? 'estado' : 'region', t.newBorders)}>
          <Table
            columns={[t.years, t.area, t.precision, ...(canEdit ? [t.actions] : [])]}
            rows={territories.map(({ from, to, areaKm2, borderPrecision }) => [
              formatPeriod(from, to),
              `${areas.format(areaKm2)} km²`,
              t.precisions[borderPrecision],
              ...(canEdit
                ? [
                    link(
                      isState ? 'estado' : 'region',
                      t.edit,
                      { from, to },
                      formatPeriod(from, to),
                    ),
                  ]
                : []),
            ])}
          />
        </Section>
      )}

      {isState && colour && (
        <Section title={t.colour} action={link('color', t.newChanges.color)}>
          <p className="choice">
            <span className="swatch" style={{ background: colourOf(colour.hue, colour.shade) }} />
            {t.hues[colour.hue]}, {t.shades[colour.shade]?.toLowerCase()}
          </p>
        </Section>
      )}

      <Section
        title={t.relations}
        action={link('relacion', t.addRelation, { type: isPlace ? 'located_in' : 'part_of' })}
      >
        <Table
          columns={[t.relation, t.withWhom, t.years, ...(canEdit ? [t.actions] : [])]}
          rows={relations.map(({ label, inverse, typeCode, entity, from, to }) => [
            label,
            <a key={entity.slug} href={`#/ficha/${entity.slug}`}>
              {entity.name}
            </a>,
            formatPeriod(from, to),
            ...(canEdit
              ? [
                  link(
                    'relacion',
                    t.edit,
                    {
                      ...{ type: typeCode, from, to },
                      entity: inverse ? entity.slug : slug,
                      object: inverse ? slug : entity.slug,
                    },
                    `${label} ${entity.name}`,
                  ),
                ]
              : []),
          ])}
        />
      </Section>

      <Section title={t.resources} action={link('recurso', t.addResource)}>
        {card.resources.length === 0 ? (
          <p>{t.noneYet}</p>
        ) : (
          <Table
            columns={[
              t.resourceTitle,
              t.resourceKind,
              t.authorsShort,
              ...(canEdit ? [t.actions] : []),
            ]}
            rows={card.resources.map(({ slug: resource, kind, title, authors, year }) => [
              title,
              t.resourceKinds[kind],
              [authors, year].filter(Boolean).join(', '),
              ...(canEdit
                ? [link('recurso', t.edit, { resource: resource ?? undefined }, title)]
                : []),
            ])}
          />
        )}
      </Section>

      <ItsChanges slug={slug} />
    </>
  );
}

/** The way to each part, always in sight. The page goes after the #, so they cannot be links. */
const Parts = ({ titles }: { titles: string[] }) => (
  <nav className="parts" aria-label={t.cardParts}>
    {titles.map((title) => (
      <button
        key={title}
        type="button"
        className="secondary"
        onClick={() => {
          const heading = document.getElementById(idOf(title));
          heading?.scrollIntoView({ block: 'start' });
          heading?.focus({ preventScroll: true });
        }}
      >
        {title}
      </button>
    ))}
  </nav>
);

const idOf = (title: string) => `part-${title}`;

interface SectionProps {
  title: string;
  action: ReactNode;
  children?: ReactNode;
}
const Section = ({ title, action, children }: SectionProps) => (
  <section aria-label={title}>
    <div className="heading">
      <h2 id={idOf(title)} tabIndex={-1}>
        {title}
      </h2>
      {action}
    </div>
    {children}
  </section>
);

function ItsChanges({ slug }: { slug: string }) {
  const filter = { text: null, status: null, mine: null, about: slug };
  const { list, error, busy, hasMore, more, refresh } = usePages<Change>(
    CHANGES_PAGE,
    async (first, skip) =>
      (await ask(operations.Changes, { first, skip, batch: null, filter })).proposedChanges,
  );
  return (
    <section aria-label={t.changes}>
      <h2 id={idOf(t.changes)} tabIndex={-1}>
        {t.changes}
      </h2>
      <ErrorMessage>{error}</ErrorMessage>
      {!list && !error && <p>{t.loading}</p>}
      {list?.length === 0 && <p>{t.noneYet}</p>}
      {list && list.length > 0 && <ChangeTable changes={list} onChange={refresh} />}
      {hasMore && (
        <button type="button" className="secondary" disabled={busy} onClick={more}>
          {t.more}
        </button>
      )}
    </section>
  );
}
