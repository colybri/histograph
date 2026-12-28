import { queries, type StateCardQuery } from '@histograph/contracts';
import { Citations } from './citations.tsx';
import type { PlaceKind } from './data.ts';
import { Description } from './description.tsx';
import type { Period } from './evolution.ts';
import { Relations } from './relations.tsx';
import { Stages, stagesIn } from './stages.tsx';
import { formatArea, formatPeriod, formatYear, t } from './text.ts';
import { useCard } from './use-card.ts';

type Card = NonNullable<StateCardQuery['entity']>;
/** The links of a region with a state. */
const HOLDING = ['region_held_by', 'part_of', 'vassal_of', 'nominal_vassal_of'];

/** The rest of what is known about a state. The map already shows its name and its extent. */
export default function StateCard({
  apiUrl,
  slug,
  year,
  onGo,
  onGoToCity,
  evolving,
  onEvolve,
}: {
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
}) {
  const card = useCard(apiUrl, queries.StateCard, { slug });
  if (card === 'loading') return <p role="status">{t.cardLoading}</p>;
  if (card === 'failed' || !card.entity) return <p role="status">{t.cardFailed}</p>;

  const { entity } = card;
  const territory = entity.territories.find(({ from, to }) => from <= year && to >= year);
  const { firstYear, lastYear, largest, stages } = entity;
  const current = stagesIn(stages, year);
  return (
    <>
      {entity.isCulture && <p>{t.culture}</p>}
      <Description entity={entity} />
      {entity.territories.length > 0 && (
        <button
          type="button"
          className="atlas-evolution"
          onClick={() => onEvolve(evolving ? null : entity.territories)}
        >
          {evolving ? t.stopEvolution : t.evolution}
        </button>
      )}
      <dl>
        {firstYear !== null && lastYear !== null && (
          <div>
            <dt>{t.existed}</dt>
            <dd>{formatPeriod(firstYear, lastYear)}</dd>
          </div>
        )}
        {current.length > 0 && (
          <div>
            <dt>{t.stage}</dt>
            <dd>{current.join(' › ')}</dd>
          </div>
        )}
        {largest && (
          <div>
            <dt>{t.largest}</dt>
            <dd>
              {formatArea(largest.areaKm2)}, {formatYear(largest.from)}{' '}
              {largest.from !== year && (
                <button
                  type="button"
                  className="atlas-link"
                  onClick={() => onGo(slug, largest.from)}
                >
                  {t.goToLargest}
                </button>
              )}
            </dd>
          </div>
        )}
        <Relations entity={entity} year={year} onGo={onGo} onGoToCity={onGoToCity} />
        <Places apiUrl={apiUrl} slug={slug} year={year} onGoToCity={onGoToCity} />
      </dl>
      <Holders entity={entity} />
      {stages.length > 0 && (
        <Stages stages={stages} year={year} onGo={(first) => onGo(slug, first)} />
      )}
      {territory && (
        <details>
          <summary>{t.border}</summary>
          <p>{t.precision[territory.borderPrecision]}</p>
          <Citations citations={territory.citations} />
        </details>
      )}
      {entity.wikidataId && (
        <p>
          <a href={`https://www.wikidata.org/wiki/${entity.wikidataId}`}>{t.seeOnWikidata}</a>
        </p>
      )}
    </>
  );
}

/** Every state that a region has been linked to, in any year. */
function Holders({ entity }: { entity: Pick<Card, 'kind' | 'relations'> }) {
  const links = entity.relations.filter(({ typeCode }) => HOLDING.includes(typeCode));
  if (entity.kind !== 'REGION' || !links.length) return null;
  return (
    <details>
      <summary>{t.holders}</summary>
      <ul>
        {links.map(({ typeCode, label, from, to, entity: { slug, name } }) => (
          <li key={typeCode + slug + from}>
            {label} {name} <small>{formatPeriod(from, to)}</small>
          </li>
        ))}
      </ul>
    </details>
  );
}

/** Its cities and its sites. Without a message when it fails: the rest of the card is still true. */
function Places({
  apiUrl,
  slug,
  year,
  onGoToCity,
}: {
  apiUrl: string;
  slug: string;
  year: number;
  onGoToCity: (slug: string, kind?: PlaceKind) => void;
}) {
  const answer = useCard(apiUrl, queries.StateCities, { slug, year });
  if (typeof answer === 'string' || !answer.entity) return null;
  const { cities, sites } = answer.entity;
  return (
    <>
      <Row
        title={t.cities}
        total={cities?.total}
        places={cities?.cities}
        onGo={(place) => onGoToCity(place)}
      />
      <Row
        title={t.sites}
        total={sites?.total}
        places={sites?.cities}
        onGo={(place) => onGoToCity(place, 'sites')}
      />
    </>
  );
}

function Row({
  title,
  total = 0,
  places = [],
  onGo,
}: {
  title: string;
  total: number | undefined;
  /** The best known ones. */
  places: { capital?: boolean; entity: { slug: string; name: string } }[] | undefined;
  onGo: (slug: string) => void;
}) {
  if (!total) return null;
  return (
    <div>
      <dt>
        {title} ({total})
      </dt>
      <dd>
        {places.map(({ capital, entity }, i) => (
          <span key={entity.slug}>
            {i > 0 && ', '}
            <button type="button" className="atlas-link" onClick={() => onGo(entity.slug)}>
              {entity.name}
            </button>
            {capital && ` (${t.capital})`}
          </span>
        ))}
        {total > places.length && '…'}
      </dd>
    </div>
  );
}
