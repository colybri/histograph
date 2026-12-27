import { queries, type StateCardQuery } from '@histograph/contracts';
import { useEffect, useState } from 'react';
import { ask } from './api.ts';
import { formatArea, formatPeriod, formatYear, t } from './text.ts';

type Card = NonNullable<StateCardQuery['entity']>;
type Relation = Card['relations'][number];

/** The rest of what is known about a state. The map already shows its name and its extent. */
export default function StateCard({
  apiUrl,
  slug,
  year,
  onGo,
}: {
  apiUrl: string;
  slug: string;
  year: number;
  /** Goes to another state in this year, or to this one in another year. */
  onGo: (slug: string, year: number) => void;
}) {
  const [card, setCard] = useState<{ slug: string; entity: Card | null }>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    ask(apiUrl, queries.StateCard, { slug }, controller.signal).then(
      ({ entity }) => setCard({ slug, entity }),
      (error) => {
        if (controller.signal.aborted) return;
        console.error(error);
        setFailed(true);
      },
    );
    return () => controller.abort();
  }, [apiUrl, slug]);

  if (failed) return <p role="status">{t.cardFailed}</p>;
  if (card?.slug !== slug) return <p role="status">{t.cardLoading}</p>;
  const { entity } = card;
  if (!entity) return <p role="status">{t.cardFailed}</p>;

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
