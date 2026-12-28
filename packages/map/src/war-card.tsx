import type { ReactNode } from 'react';
import type { Campaign, HistoricalEvent, War, WarMember } from './data.ts';
import { sideColour } from './style.ts';
import { formatDate, formatDating, t } from './text.ts';

/** The wars that are part of one, and the ones that are part of those. With the one itself. */
export function partsOf(wars: readonly War[], slug: string): Set<string> {
  const parts = new Set([slug]);
  // The ones that are added on the way are also visited, and each one only once.
  for (const whole of parts) {
    for (const war of wars) if (war.parent === whole) parts.add(war.slug);
  }
  return parts;
}

/** The side of each member in a year, by its address, counting from 1. */
export function sidesIn({ sides }: Pick<War, 'sides'>, year: number): Map<string, number> {
  const found = new Map<string, number>();
  for (const [i, { members }] of sides.entries()) {
    for (const { state, from, to } of members) {
      // Who changes sides in a year is already in the new one.
      if (state !== null && from <= year && year <= to) {
        const before = found.get(state);
        if (before === undefined || startsLater(sides, state, year, i, before - 1)) {
          found.set(state, i + 1);
        }
      }
    }
  }
  return found;
}
const startsLater = (
  sides: War['sides'],
  state: string,
  year: number,
  side: number,
  other: number,
): boolean => {
  const start = (i: number) =>
    Math.max(
      ...(sides[i]?.members ?? [])
        .filter((one) => one.state === state && one.from <= year && year <= one.to)
        .map(({ from }) => from),
    );
  return start(side) > start(other);
};

function formatStay({ joined, withdrew }: WarMember): string {
  const parts = [
    ...(joined ? [`${t.since} ${formatDate(joined)}`] : []),
    ...(withdrew ? [`${t.until} ${formatDate(withdrew)}`] : []),
  ];
  return parts.length ? ` (${parts.join(' ')})` : '';
}

/** Between whom a war was, how it ended, and what is part of it. */
export function WarCard({
  war,
  wars,
  campaigns,
  events,
  year,
  states,
  onGo,
  onGoToWar,
  onGoToCampaign,
  onGoToEvent,
  children,
}: {
  war: War;
  wars: readonly War[];
  /** The ones of the war and of its parts, in order, like the events. */
  campaigns: readonly Campaign[];
  events: readonly HistoricalEvent[];
  year: number;
  /** The ones of this year: only what is there leads to its card. */
  states: readonly { slug: string }[];
  onGo: (slug: string, year: number) => void;
  onGoToWar: (war: War) => void;
  onGoToCampaign: (campaign: Campaign) => void;
  onGoToEvent: (event: HistoricalEvent) => void;
  /** What plays it. */
  children: ReactNode;
}) {
  const { name, kind, sides, result, source, reference } = war;
  const larger = wars.find(({ slug }) => slug === war.parent);
  const parts = wars.filter(({ parent }) => parent === war.slug);
  return (
    <>
      <h2>{name}</h2>
      <p>
        {t.warKind[kind]}, {formatDating(war)}
      </p>
      {larger && (
        <p>
          {t.partOf}{' '}
          <button type="button" className="atlas-link" onClick={() => onGoToWar(larger)}>
            {larger.name}
          </button>
        </p>
      )}
      {children}
      <dl>
        {sides.map((side, i) => (
          <div key={side.name}>
            <dt>
              <span className="atlas-side" style={{ background: sideColour(i + 1) }} />
              {side.name}
              {side.won && ` (${t.won})`}
            </dt>
            {side.members.map((member) => (
              <dd key={`${member.name} ${member.from}`}>
                {member.state !== null && states.some(({ slug }) => slug === member.state) ? (
                  <button
                    type="button"
                    className="atlas-link"
                    onClick={() => onGo(member.state ?? '', year)}
                  >
                    {member.name}
                  </button>
                ) : (
                  member.name
                )}
                {formatStay(member)}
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
        {parts.length > 0 && (
          <div>
            <dt>{t.warParts}</dt>
            {parts.map((part) => (
              <dd key={part.slug}>
                <button type="button" className="atlas-link" onClick={() => onGoToWar(part)}>
                  {part.name}
                </button>{' '}
                <small>{formatDating(part)}</small>
              </dd>
            ))}
          </div>
        )}
        {campaigns.length > 0 && (
          <div>
            <dt>{t.campaigns}</dt>
            {campaigns.map((campaign) => (
              <dd key={campaign.slug}>
                <button
                  type="button"
                  className="atlas-link"
                  onClick={() => onGoToCampaign(campaign)}
                >
                  {campaign.name}
                </button>{' '}
                <small>
                  {campaign.sideName}, {formatDating(campaign)}
                </small>
              </dd>
            ))}
          </div>
        )}
        {events.length > 0 && (
          <div>
            <dt>{t.warEvents}</dt>
            {events.map((event) => (
              <dd key={event.slug}>
                <button type="button" className="atlas-link" onClick={() => onGoToEvent(event)}>
                  {event.name}
                </button>{' '}
                <small>{formatDating(event)}</small>
              </dd>
            ))}
          </div>
        )}
      </dl>
      <p>
        {t.editedSource} {reference ? <a href={reference}>{source}</a> : source}.
      </p>
    </>
  );
}
