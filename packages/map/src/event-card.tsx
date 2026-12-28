import type { EventParty, HistoricalEvent } from './data.ts';
import { formatDating, t } from './text.ts';

const ROLES = ['attacker', 'defender', 'signatory', 'mediator', 'other'] as const;

/** Who took part, by what they did. Without the roles that nobody had. */
export const byRole = (parties: readonly EventParty[]) =>
  ROLES.map((role) => ({ role, parties: parties.filter((party) => party.role === role) })).filter(
    (group) => group.parties.length > 0,
  );

/** What happened, when, where, between whom, and how it ended. */
export function EventCard({
  event,
  year,
  states,
  onGo,
  onGoToCity,
}: {
  event: HistoricalEvent;
  year: number;
  /** The ones of this year: only what is there leads to its card. */
  states: readonly { slug: string }[];
  onGo: (slug: string, year: number) => void;
  onGoToCity: (slug: string) => void;
}) {
  const { name, kind, first, last, calendar, place, parties, result, source, reference } = event;
  const hasDay = first.day !== null || last.day !== null;
  return (
    <>
      <h2>{name}</h2>
      <p>
        {t.eventKind[kind]}, {formatDating(event)}
      </p>
      <dl>
        {byRole(parties).map((group) => (
          <div key={group.role}>
            <dt>{t.eventRole[group.role]}</dt>
            {group.parties.map(({ name: party, state, leaders, won }) => (
              <dd key={party}>
                {state !== null && states.some(({ slug }) => slug === state) ? (
                  <button type="button" className="atlas-link" onClick={() => onGo(state, year)}>
                    {party}
                  </button>
                ) : (
                  party
                )}
                {won && ` (${t.won})`}
                {leaders && (
                  <small>
                    <br />
                    {t.ledBy} {leaders}
                  </small>
                )}
              </dd>
            ))}
          </div>
        ))}
        {result && (
          <div>
            <dt>{t.result}</dt>
            <dd>{result}</dd>
          </div>
        )}
        {place && (
          <div>
            <dt>{t.eventPlace}</dt>
            <dd>
              <button type="button" className="atlas-link" onClick={() => onGoToCity(place.slug)}>
                {place.name}
              </button>
            </dd>
          </div>
        )}
      </dl>
      <p>
        {t.approximatePoint} {hasDay && calendar === 'julian' && t.julian}
      </p>
      <p>
        {t.editedSource} {reference ? <a href={reference}>{source}</a> : source}.
      </p>
    </>
  );
}
