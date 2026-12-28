import { inYear, type Route } from './data.ts';
import { formatPeriod, t } from './text.ts';

/** What a route was, when, and of whom in a year. */
export function RouteCard({
  route,
  year,
  states,
  onGo,
}: {
  route: Route;
  year: number;
  /** The ones of this year: only what is there leads to its card. */
  states: readonly { slug: string }[];
  onGo: (slug: string, year: number) => void;
}) {
  const { name, kind, description, resource, from, to, source, reference } = route;
  const linked = inYear(route.states, year);
  return (
    <>
      <h2>{name}</h2>
      <p>
        {t.routeKind[kind]}, {formatPeriod(from, to)}
      </p>
      {description && <p className="atlas-description">{description}</p>}
      {(linked.length > 0 || resource) && (
        <dl>
          {resource && (
            <div>
              <dt>{t.routeResource}</dt>
              <dd>{resource}</dd>
            </div>
          )}
          {linked.length > 0 && (
            <div>
              <dt>{t.routeStates}</dt>
              <dd>
                {linked.map(({ slug, name: state }, i) => (
                  <span key={slug}>
                    {i > 0 && ', '}
                    {states.some((one) => one.slug === slug) ? (
                      <button type="button" className="atlas-link" onClick={() => onGo(slug, year)}>
                        {state}
                      </button>
                    ) : (
                      state
                    )}
                  </span>
                ))}
              </dd>
            </div>
          )}
        </dl>
      )}
      <p>{t.approximateRoute}</p>
      <p>
        {t.editedSource} {reference ? <a href={reference}>{source}</a> : source}.
      </p>
    </>
  );
}
