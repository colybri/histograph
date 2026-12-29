import type { ReactNode } from 'react';
import { inYear, type Leg, type Route, type RouteParticipant, type RouteStop } from './data.ts';
import { groupsOf } from './march.ts';
import { MAX_SIDES, PALETTES, sideColour } from './style.ts';
import { formatDate, formatDating, formatPeriod, t } from './text.ts';

/** The least that is known of any of them. */
function certaintyOf(legs: readonly Leg[]): string {
  const supposed = legs.filter(({ certainty }) => certainty === 'supposed').length;
  if (supposed) return supposed < legs.length ? t.certainty.partlySupposed : t.certainty.supposed;
  return legs.every(({ certainty }) => certainty === 'known')
    ? t.certainty.known
    : t.certainty.approximate;
}

/** The ones with the same role together, in the order in which each role comes up. */
function byRole(all: readonly RouteParticipant[]) {
  const roles = [...new Set(all.map(({ role }) => role))];
  return roles.map((role) => {
    const own = all.filter((one) => one.role === role);
    // Before the roles, all of them were states that had the route or used it.
    const unsaid = own.every(({ slug }) => slug) ? t.routeStates : t.participants;
    return { label: role ? t.participantRole[role] : unsaid, own };
  });
}

/** What a route was, when, who took part in it, and its parts. */
export function RouteCard({
  route,
  year,
  states,
  onGo,
  onGoToPlace,
  children,
}: {
  route: Route;
  year: number;
  /** The ones of this year: only what is there leads to its card. */
  states: readonly { slug: string }[];
  onGo: (slug: string, year: number) => void;
  /** To the city or the site of a stop. */
  onGoToPlace: (stop: RouteStop) => void;
  /** What plays it, if it advances. */
  children?: ReactNode;
}) {
  const { name, kind, description, resource, from, to, source, reference } = route;
  const { subtype, otherKinds, journey, calendar, stops } = route;
  // A journey is seen whole, because each year only has a part of it.
  const participants = byRole(journey ? route.states : inYear(route.states, year));
  const legs = journey ? route.legs : inYear(route.legs, year);
  const media = [...new Set(legs.map(({ medium }) => t.medium[medium]))].join(', ');
  const groups = kind === 'river' ? null : groupsOf(route);
  const hasDay = legs.some(
    ({ trip }) => (trip?.departed.day ?? trip?.arrived.day ?? null) !== null,
  );
  const sources = new Map(
    legs.flatMap((leg) => (leg.source ? [[leg.source.title, leg.source]] : [])),
  );
  return (
    <>
      <h2>{name}</h2>
      <p>
        {t.routeKind[kind]}
        {subtype && ` · ${subtype}`}, {formatPeriod(from, to)}
      </p>
      {description && <p className="atlas-description">{description}</p>}
      {children}
      {(participants.length > 0 || resource || kind !== 'river') && (
        <dl>
          {otherKinds.length > 0 && (
            <div>
              <dt>{t.alsoKinds}</dt>
              <dd>{otherKinds.map((other) => t.routeKindShort[other]).join('; ')}</dd>
            </div>
          )}
          {participants.map(({ label, own }) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>
                {own.map(({ slug, name: who }, i) => (
                  <span key={slug ?? who}>
                    {i > 0 && ', '}
                    {slug && states.some((one) => one.slug === slug) ? (
                      <button type="button" className="atlas-link" onClick={() => onGo(slug, year)}>
                        {who}
                      </button>
                    ) : (
                      who
                    )}
                  </span>
                ))}
              </dd>
            </div>
          ))}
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
          {groups && (
            <div>
              <dt>{t.routeGroups[groups.by]}</dt>
              {groups.names.map((group, i) => (
                <dd key={group}>
                  <span
                    className="atlas-side"
                    style={{ background: sideColour((i % MAX_SIDES) + 1) }}
                  />
                  {group}{' '}
                  <small>{periodOf(route.legs.filter((leg) => leg[groups.by] === group))}</small>
                </dd>
              ))}
              {route.legs.some((leg) => !leg[groups.by]) && (
                <dd>
                  <span
                    className="atlas-side"
                    style={{
                      background: `light-dark(${PALETTES.light[kind]}, ${PALETTES.dark[kind]})`,
                    }}
                  />
                  {t.routeRest}
                </dd>
              )}
            </div>
          )}
          {stops.length > 0 && (
            <div>
              <dt>{t.stops}</dt>
              <dd>
                <ol className="atlas-movements">
                  {stops.map((stop, i) => (
                    <li key={i}>
                      {stop.slug ? (
                        <button
                          type="button"
                          className="atlas-link"
                          onClick={() => onGoToPlace(stop)}
                        >
                          {stop.name}
                        </button>
                      ) : (
                        stop.name
                      )}{' '}
                      <small>
                        {[
                          stop.role !== 'stop' && t.stopRole[stop.role],
                          stop.date && formatDate(stop.date),
                        ]
                          .filter(Boolean)
                          .join(', ')}
                      </small>
                    </li>
                  ))}
                </ol>
              </dd>
            </div>
          )}
          {journey && (
            <div>
              <dt>{t.trips}</dt>
              <dd>
                <ol className="atlas-movements">
                  {legs.map(({ trip, branch, stage, medium }, i) => (
                    <li key={i}>
                      {[branch, stage].filter(Boolean).map((part) => `${part}, `)}
                      {trip &&
                        formatDating({
                          ...{ first: trip.departed, last: trip.arrived },
                          ...{ approximate: false, calendar },
                        })}
                      <small>, {t.medium[medium]}</small>
                    </li>
                  ))}
                </ol>
              </dd>
            </div>
          )}
          {sources.size > 0 && (
            <div>
              <dt>{t.otherSources}</dt>
              {[...sources.values()].map(({ title, url, locator }) => (
                <dd key={title}>
                  {url ? <a href={url}>{title}</a> : title}
                  {locator && `, ${locator}`}
                </dd>
              ))}
            </div>
          )}
        </dl>
      )}
      <p>
        {certaintyOf(legs)} {hasDay && calendar === 'julian' && t.julian}
      </p>
      <p>
        {t.editedSource} {reference ? <a href={reference}>{source}</a> : source}.
      </p>
    </>
  );
}

const periodOf = (legs: readonly Leg[]) =>
  formatPeriod(Math.min(...legs.map(({ from }) => from)), Math.max(...legs.map(({ to }) => to)));
