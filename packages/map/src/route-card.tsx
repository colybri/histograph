import { inYear, type Leg, type Route } from './data.ts';
import { formatPeriod, t } from './text.ts';

/** The least that is known of any of them. */
function certaintyOf(legs: readonly Leg[]): string {
  const supposed = legs.filter(({ certainty }) => certainty === 'supposed').length;
  if (supposed) return supposed < legs.length ? t.certainty.partlySupposed : t.certainty.supposed;
  return legs.every(({ certainty }) => certainty === 'known')
    ? t.certainty.known
    : t.certainty.approximate;
}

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
  const { subtype, otherKinds } = route;
  const linked = inYear(route.states, year);
  const legs = inYear(route.legs, year);
  const media = [...new Set(legs.map(({ medium }) => t.medium[medium]))].join(', ');
  return (
    <>
      <h2>{name}</h2>
      <p>
        {t.routeKind[kind]}
        {subtype && ` · ${subtype}`}, {formatPeriod(from, to)}
      </p>
      {description && <p className="atlas-description">{description}</p>}
      {(linked.length > 0 || resource || kind !== 'river') && (
        <dl>
          {otherKinds.length > 0 && (
            <div>
              <dt>{t.alsoKinds}</dt>
              <dd>{otherKinds.map((other) => t.routeKindShort[other]).join('; ')}</dd>
            </div>
          )}
          {kind !== 'river' && (
            <div>
              <dt>{t.goesBy}</dt>
              <dd>{media}</dd>
            </div>
          )}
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
      <p>{certaintyOf(legs)}</p>
      <p>
        {t.editedSource} {reference ? <a href={reference}>{source}</a> : source}.
      </p>
    </>
  );
}
