import { type CityCardQuery, queries } from '@histograph/contracts';
import { Citations } from './citations.tsx';
import type { PlaceKind } from './data.ts';
import { Description } from './description.tsx';
import { Relations } from './relations.tsx';
import { Resources, useResources } from './resources.tsx';
import { formatPeriod, formatYear, t } from './text.ts';
import { useCard } from './use-card.ts';

type Relation = NonNullable<CityCardQuery['entity']>['relations'][number];

/** The state of the city says them already. */
const SHOWN = ['located_in', 'capital_of'];

/** The state of a city or a site in each year, and since when it is known. */
export default function CityCard({
  apiUrl,
  slug,
  year,
  onGo,
  onGoToCity,
}: {
  apiUrl: string;
  slug: string;
  year: number;
  /** Goes to a state in this year. */
  onGo: (slug: string, year: number) => void;
  onGoToCity: (slug: string, kind?: PlaceKind) => void;
}) {
  const card = useCard(apiUrl, queries.CityCard, { slug });
  const kinds = useResources(apiUrl, slug);
  if (card === 'loading') return <p role="status">{t.cardLoading}</p>;
  if (card === 'failed' || !card.entity?.city) return <p role="status">{t.cardFailed}</p>;

  const { name, city, firstYear, relations, wikidataId } = card.entity;
  const states = statesOf(relations);
  const current = states.filter(({ from, to }) => from <= year && to >= year);
  return (
    <>
      <Description entity={card.entity} />
      <dl>
        <div>
          <dt>{t.cityState}</dt>
          <dd>
            {current.length === 0 && t.cityWithoutState}
            {current.map(({ slug: state, name, capital }, i) => (
              <span key={state}>
                {i > 0 && ', '}
                <button type="button" className="atlas-link" onClick={() => onGo(state, year)}>
                  {name}
                </button>
                {capital.some(([from, to]) => from <= year && to >= year) && ` (${t.capital})`}
              </span>
            ))}
          </dd>
        </div>
        <Relations
          entity={{
            name,
            relations: relations.filter(({ typeCode }) => !SHOWN.includes(typeCode)),
          }}
          year={year}
          onGo={onGo}
          onGoToCity={onGoToCity}
        />
        {firstYear !== null && (
          <div>
            <dt>{t.citySince[city.since]}</dt>
            <dd>{formatYear(firstYear)}</dd>
          </div>
        )}
      </dl>
      {kinds.map(({ title, resources }) => (
        <section key={title} className="atlas-kind">
          <h3>{title}</h3>
          <Resources resources={resources} />
        </section>
      ))}
      <details>
        <summary>{t.cityStates}</summary>
        <ul>
          {states.map(({ slug: state, name, from, to }) => (
            <li key={state + from}>
              {name} <small>{formatPeriod(from, to)}</small>
            </li>
          ))}
        </ul>
        <p>{t.cityStatesSource}</p>
      </details>
      <details>
        <summary>{t.citySource}</summary>
        <Citations citations={city.citations} />
      </details>
      {wikidataId && (
        <p>
          <a href={`https://www.wikidata.org/wiki/${wikidataId}`}>{t.seeOnWikidata}</a>
        </p>
      )}
    </>
  );
}

/** In order of time, each with the years in which the city was a capital, of it or of its empire. */
export function statesOf(relations: readonly Relation[]) {
  const capitals = relations.filter(({ typeCode }) => typeCode === 'capital_of');
  return relations
    .filter(({ typeCode }) => typeCode === 'located_in')
    .map(({ from, to, entity }) => ({
      ...entity,
      from,
      to,
      capital: capitals
        .filter((other) => other.entity.name === entity.name)
        .map((other): [number, number] => [other.from, other.to]),
    }));
}
