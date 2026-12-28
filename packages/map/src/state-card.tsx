import { queries } from '@histograph/contracts';
import { Citations } from './citations.tsx';
import { Relations } from './relations.tsx';
import { Stages, stagesIn } from './stages.tsx';
import { formatArea, formatPeriod, formatYear, t } from './text.ts';
import { useCard } from './use-card.ts';

/** The rest of what is known about a state. The map already shows its name and its extent. */
export default function StateCard({
  apiUrl,
  slug,
  year,
  onGo,
  onGoToCity,
}: {
  apiUrl: string;
  slug: string;
  year: number;
  /** Goes to another state in this year, or to this one in another year. */
  onGo: (slug: string, year: number) => void;
  onGoToCity: (slug: string) => void;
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
        <Cities apiUrl={apiUrl} slug={slug} year={year} onGoToCity={onGoToCity} />
      </dl>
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

/** Without a message when it fails: the rest of the card is still true. */
function Cities({
  apiUrl,
  slug,
  year,
  onGoToCity,
}: {
  apiUrl: string;
  slug: string;
  year: number;
  onGoToCity: (slug: string) => void;
}) {
  const answer = useCard(apiUrl, queries.StateCities, { slug, year });
  if (typeof answer === 'string' || !answer.entity?.cities?.total) return null;
  const { total, cities } = answer.entity.cities;
  return (
    <div>
      <dt>
        {t.cities} ({total})
      </dt>
      <dd>
        {cities.map(({ capital, entity }, i) => (
          <span key={entity.slug}>
            {i > 0 && ', '}
            <button type="button" className="atlas-link" onClick={() => onGoToCity(entity.slug)}>
              {entity.name}
            </button>
            {capital && ` (${t.capital})`}
          </span>
        ))}
        {total > cities.length && '…'}
      </dd>
    </div>
  );
}
