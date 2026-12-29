import { queries, type StateCardQuery } from '@histograph/contracts';
import { type ReactNode, useRef } from 'react';
import { Citations } from './citations.tsx';
import type { PlaceKind } from './data.ts';
import { Description } from './description.tsx';
import type { Period } from './evolution.ts';
import { Relations } from './relations.tsx';
import { Resources, useResources } from './resources.tsx';
import { Stages, stagesIn } from './stages.tsx';
import { formatArea, formatPeriod, formatYear, t } from './text.ts';
import { useCard, useLatest } from './use-card.ts';

type Card = NonNullable<StateCardQuery['entity']>;
/** The links of a region with a state. */
const HOLDING = ['region_held_by', 'part_of', 'vassal_of', 'nominal_vassal_of'];

interface Props {
  apiUrl: string;
  slug: string;
  year: number;
  /** Goes to another state in this year, or to this one in another year. */
  onGo: (slug: string, year: number) => void;
  onGoToCity: (slug: string, kind?: PlaceKind) => void;
  /** Whether its evolution is being seen. */
  evolving: boolean;
  /** Starts it with the years of each of its borders, or ends it. */
  onEvolve: (periods: Period[] | null) => void;
  /** Whether all that is known is shown, and not only the basics. */
  extended: boolean;
  onExtend: (extended: boolean) => void;
}

/** The rest of what is known about a state. The map already shows its name and its extent. */
export default function StateCard(props: Props) {
  const { apiUrl, slug, year, onGo, onGoToCity, evolving, onEvolve, extended, onExtend } = props;
  const card = useCard(apiUrl, queries.StateCard, { slug });
  if (card === 'loading') return <p role="status">{t.cardLoading}</p>;
  if (card === 'failed' || !card.entity) return <p role="status">{t.cardFailed}</p>;

  const { entity } = card;
  const { firstYear, lastYear, largest, stages } = entity;
  const current = stagesIn(stages, year);
  const basics = (
    <dl>
      {firstYear !== null && lastYear !== null && (
        <div>
          <dt>{t.existed}</dt>
          <dd>{formatPeriod(firstYear, lastYear)}</dd>
        </div>
      )}
      {largest && (
        <div>
          <dt>{t.largest}</dt>
          <dd>
            {formatArea(largest.areaKm2)}, {formatYear(largest.from)}{' '}
            {largest.from !== year && (
              <button type="button" className="atlas-link" onClick={() => onGo(slug, largest.from)}>
                {t.goToLargest}
              </button>
            )}
          </dd>
        </div>
      )}
      {current.length > 0 && (
        <div>
          <dt>{t.stage}</dt>
          <dd>{current.join(' › ')}</dd>
        </div>
      )}
      <Relations entity={entity} year={year} onGo={onGo} onGoToCity={onGoToCity} />
    </dl>
  );
  return (
    <>
      {entity.isCulture && <p className="atlas-tag">{t.culture}</p>}
      <div className="atlas-actions">
        {entity.territories.length > 0 && (
          <button
            type="button"
            className="atlas-action"
            onClick={() => onEvolve(evolving ? null : entity.territories)}
          >
            {evolving ? t.stopEvolution : t.evolution}
          </button>
        )}
        <button
          type="button"
          className="atlas-action"
          aria-expanded={extended}
          onClick={() => onExtend(!extended)}
        >
          {extended ? t.lessDetail : t.moreDetail}
        </button>
      </div>
      {extended ? (
        // Another state starts again from the top, and with nothing of the last one.
        <Sections key={slug} {...props} entity={entity}>
          {basics}
        </Sections>
      ) : (
        <>
          {entity.description && (
            <p className="atlas-description atlas-extract">{entity.description}</p>
          )}
          {basics}
        </>
      )}
    </>
  );
}

/** All that is known, with a way to go to each part. The empty ones are not there. */
function Sections({
  apiUrl,
  slug,
  year,
  onGo,
  onGoToCity,
  entity,
  children,
}: Props & { entity: Card; children: ReactNode }) {
  const list = useRef<HTMLDivElement>(null);
  // Without a message when it fails: the rest of the card is still true.
  const { cities, sites } = useLatest(apiUrl, queries.StateCities, { slug, year })?.entity ?? {};
  const resources = useResources(apiUrl, slug);
  const territory = entity.territories.find(({ from, to }) => from <= year && to >= year);
  const holders = holdersOf(entity);
  const sections: { title: string; count?: number; content: ReactNode }[] = [
    { title: t.description, content: entity.description && <Description entity={entity} /> },
    {
      title: t.cities,
      count: cities?.total ?? 0,
      content: cities?.total && <Places {...cities} onGo={(place) => onGoToCity(place)} />,
    },
    {
      title: t.sites,
      count: sites?.total ?? 0,
      content: sites?.total && <Places {...sites} onGo={(place) => onGoToCity(place, 'sites')} />,
    },
    {
      title: t.stages,
      count: entity.stages.length,
      content: entity.stages.length > 0 && (
        <Stages stages={entity.stages} year={year} onGo={(first) => onGo(slug, first)} />
      ),
    },
    ...resources.map(({ title, resources }) => ({
      title,
      count: resources.length,
      content: <Resources resources={resources} />,
    })),
    {
      title: t.holders,
      count: holders.length,
      content: holders.length > 0 && <Holders links={holders} />,
    },
    {
      title: t.sourcesTitle,
      content: (territory || entity.wikidataId) && (
        <>
          {territory && (
            <>
              <h4>{t.border}</h4>
              <p>{t.precision[territory.borderPrecision]}</p>
              <Citations citations={territory.citations} />
            </>
          )}
          {entity.wikidataId && (
            <p>
              <a href={`https://www.wikidata.org/wiki/${entity.wikidataId}`}>{t.seeOnWikidata}</a>
            </p>
          )}
        </>
      ),
    },
  ].filter(({ content }) => content);

  const goTo = (title: string) => {
    const section = list.current?.querySelector<HTMLElement>(`[data-section="${title}"]`);
    if (!list.current || !section) return;
    // Only the list: `scrollIntoView` also moves the card, and takes its name and its buttons away.
    const { top } = list.current.getBoundingClientRect();
    list.current.scrollBy({ top: section.getBoundingClientRect().top - top });
    section.querySelector('h3')?.focus({ preventScroll: true });
  };
  return (
    <>
      <nav className="atlas-parts" aria-label={t.parts}>
        {sections.map(({ title, count }) => (
          <button key={title} type="button" onClick={() => goTo(title)}>
            {title} {count !== undefined && <small>{count}</small>}
          </button>
        ))}
      </nav>
      <div className="atlas-sections" ref={list}>
        {children}
        {sections.map(({ title, content }) => (
          <section key={title} data-section={title}>
            <h3 tabIndex={-1}>{title}</h3>
            {content}
          </section>
        ))}
      </div>
    </>
  );
}

/** Every state that a region has been linked to, in any year. */
const holdersOf = ({ kind, relations }: Pick<Card, 'kind' | 'relations'>) =>
  kind === 'REGION' ? relations.filter(({ typeCode }) => HOLDING.includes(typeCode)) : [];

const Holders = ({ links }: { links: Card['relations'] }) => (
  <ul>
    {links.map(({ typeCode, label, from, to, entity: { slug, name } }) => (
      <li key={typeCode + slug + from}>
        {label} {name} <small>{formatPeriod(from, to)}</small>
      </li>
    ))}
  </ul>
);

/** The best known cities or sites of a state in a year. */
const Places = ({
  total,
  cities,
  onGo,
}: {
  total: number;
  cities: { capital?: boolean; entity: { slug: string; name: string } }[];
  onGo: (slug: string) => void;
}) => (
  <>
    <ul className="atlas-places">
      {cities.map(({ capital, entity }) => (
        <li key={entity.slug}>
          <button type="button" onClick={() => onGo(entity.slug)}>
            {entity.name}
            {capital && <small> {t.capital}</small>}
          </button>
        </li>
      ))}
    </ul>
    {total > cities.length && (
      <p>
        {t.andMore} {total - cities.length}
      </p>
    )}
  </>
);
