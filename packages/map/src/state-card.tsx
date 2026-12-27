import { queries, type StateCardQuery } from '@histograph/contracts';
import { formatArea, formatPeriod, formatYear, t } from './text.ts';
import { useCard } from './use-card.ts';

type Card = NonNullable<StateCardQuery['entity']>;
type Relation = Card['relations'][number];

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
  const { firstYear, lastYear, largest } = entity;
  return (
    <>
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
        {groupRelations(entity, year).map(({ label, relations }) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>
              {relations.map(({ type, entity: other }, i) => (
                <span key={other.slug}>
                  {i > 0 && ', '}
                  {type === 'BELONGS_TO_GROUP' ? (
                    other.name
                  ) : (
                    <button
                      type="button"
                      className="atlas-link"
                      onClick={() => onGo(other.slug, year)}
                    >
                      {other.name}
                    </button>
                  )}
                </span>
              ))}
            </dd>
          </div>
        ))}
        <Cities apiUrl={apiUrl} slug={slug} year={year} onGoToCity={onGoToCity} />
      </dl>
      {territory && (
        <details>
          <summary>{t.border}</summary>
          <p>{t.precision[territory.borderPrecision]}</p>
          <ul>
            {territory.citations.map(({ locator, title, url, license }) => (
              <li key={title + locator}>
                <a href={url}>{title}</a> ({license}): {locator}
              </li>
            ))}
          </ul>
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

/** The ones of this year, with the same words together. */
export function groupRelations(
  { name, relations }: Pick<Card, 'name' | 'relations'>,
  year: number,
): { label: string; relations: Relation[] }[] {
  const current = relations.filter(
    ({ from, to, entity }) =>
      // The heart of an empire has its name, and says nothing new.
      from <= year && to >= year && entity.name !== name,
  );
  const groups = Map.groupBy(current, ({ type, inverse }) => t.relations[type][inverse ? 1 : 0]);
  return [...groups].map(([label = '', group]) => ({ label, relations: group }));
}
