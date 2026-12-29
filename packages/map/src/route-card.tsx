import type { ReactNode } from 'react';
import {
  inYear,
  type Leg,
  type Route,
  type RouteGood,
  type RouteParticipant,
  type RouteStop,
} from './data.ts';
import { coloursOf, groupsOf } from './march.ts';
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
  whole,
  routes,
  year,
  states,
  onGo,
  onGoToPlace,
  onGoToRoute,
  onGoToWar,
  children,
}: {
  route: Route;
  /** With the legs of the ones that are part of it. */
  whole: Route;
  /** All of them, for the larger one and for the ones that are part of it. */
  routes: readonly Route[];
  year: number;
  /** The ones of this year: only what is there leads to its card. */
  states: readonly { slug: string }[];
  onGo: (slug: string, year: number) => void;
  /** To the city or the site of a stop. */
  onGoToPlace: (stop: RouteStop) => void;
  onGoToRoute: (route: Route) => void;
  /** Nothing if the wars are not on the map. */
  onGoToWar: ((slug: string) => void) | undefined;
  /** What plays it, if it advances. */
  children?: ReactNode;
}) {
  const { name, kind, description, goods, figures, causes, war, from, to } = route;
  const { subtype, otherKinds, calendar, stops, source, reference } = route;
  const { journey } = whole;
  const larger = routes.find(({ slug }) => slug === route.parent);
  const parts = routes.filter(({ parent }) => parent === route.slug);
  const colours = coloursOf(route, routes);
  // A journey is seen whole, because each year only has a part of it.
  const participants = byRole(journey ? route.states : inYear(route.states, year));
  const legs = journey ? whole.legs : inYear(whole.legs, year);
  const trips = route.legs.filter(({ trip }) => trip);
  const media = [...new Set(legs.map(({ medium }) => t.medium[medium]))].join(', ');
  const groups = kind === 'river' || parts.length ? null : groupsOf(route);
  const hasDay = legs.some(
    ({ trip }) => (trip?.departed.day ?? trip?.arrived.day ?? null) !== null,
  );
  const sources = new Map(
    [...legs, ...figures].flatMap((leg) => (leg.source ? [[leg.source.title, leg.source]] : [])),
  );
  return (
    <>
      <h2>{name}</h2>
      <p>
        {t.routeKind[kind]}
        {subtype && ` · ${subtype}`}, {formatPeriod(from, to)}
      </p>
      {larger && (
        <p>
          {t.partOf}{' '}
          <button type="button" className="atlas-link" onClick={() => onGoToRoute(larger)}>
            {larger.name}
          </button>
        </p>
      )}
      {description && <p className="atlas-description">{description}</p>}
      {children}
      {(participants.length > 0 || goods.length > 0 || kind !== 'river') && (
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
          {causes.length > 0 && (
            <div>
              <dt>{t.causes}</dt>
              <dd>{causes.map((cause) => t.cause[cause]).join(', ')}</dd>
            </div>
          )}
          {war && (
            <div>
              <dt>{t.ofWar}</dt>
              <dd>
                {onGoToWar ? (
                  <button type="button" className="atlas-link" onClick={() => onGoToWar(war.slug)}>
                    {war.name}
                  </button>
                ) : (
                  war.name
                )}
              </dd>
            </div>
          )}
          {goods.length > 0 && (
            <div>
              <dt>{t.goods}</dt>
              {goods.map((good, i) => (
                <dd key={`${i} ${good.name}`}>
                  {good.name} <small>{wayOfGood(good, route)}</small>
                </dd>
              ))}
            </div>
          )}
          {figures.length > 0 && (
            <div>
              <dt>{t.figures}</dt>
              {figures.map((figure, i) => (
                <dd key={`${i} ${figure.unit}`}>
                  {`${amounts.format(figure.quantity)} ${figure.unit} `}
                  <small>
                    {[formatPeriod(figure.from, figure.to), figure.source?.title]
                      .filter(Boolean)
                      .join(', ')}
                  </small>
                </dd>
              ))}
            </div>
          )}
          {parts.length > 0 && (
            <div>
              <dt>{t.routeParts}</dt>
              {parts.map((part) => (
                <dd key={part.slug}>
                  <span
                    className="atlas-side"
                    style={{
                      background: sideColour((((colours.get(part.slug) ?? 1) - 1) % MAX_SIDES) + 1),
                    }}
                  />
                  <button type="button" className="atlas-link" onClick={() => onGoToRoute(part)}>
                    {part.name}
                  </button>{' '}
                  <small>{formatPeriod(part.from, part.to)}</small>
                </dd>
              ))}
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
          {trips.length > 0 && (
            <div>
              <dt>{t.trips}</dt>
              <dd>
                <ol className="atlas-movements">
                  {trips.map(({ trip, branch, stage, medium }, i) => (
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
        {legs.length > 0 && certaintyOf(legs)} {hasDay && calendar === 'julian' && t.julian}
      </p>
      <p>
        {t.editedSource} {reference ? <a href={reference}>{source}</a> : source}.
      </p>
    </>
  );
}

const amounts = new Intl.NumberFormat('es', { maximumFractionDigits: 2, useGrouping: 'always' });

/** Where something was taken, by the ends of the route if they are known, and along which leg. */
function wayOfGood({ direction, leg }: RouteGood, { legs, stops }: Route): string {
  const part = leg === null ? undefined : legs[leg];
  const end = (role: RouteStop['role']) => {
    const all = stops.filter((stop) => stop.role === role);
    return leg === null && all.length === 1 ? all[0]?.name : undefined;
  };
  const place =
    direction === 'forward' ? end('destination') : direction === 'backward' && end('origin');
  return [
    part && (part.stage ?? part.branch ?? `${t.trip} ${(leg ?? 0) + 1}`),
    place ? `${t.towards} ${place}` : direction !== 'none' && t.goodDirection[direction],
  ]
    .filter(Boolean)
    .join(', ');
}

const periodOf = (legs: readonly Leg[]) =>
  formatPeriod(Math.min(...legs.map(({ from }) => from)), Math.max(...legs.map(({ to }) => to)));
