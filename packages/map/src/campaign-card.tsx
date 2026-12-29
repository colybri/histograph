import type { ReactNode } from 'react';
import type { Campaign, HistoricalEvent, War } from './data.ts';
import { sideColour } from './style.ts';
import { formatDating, t } from './text.ts';

/** The way of an army: whose it was, each of its movements with its source, and its battles. */
export function CampaignCard({
  campaign,
  war,
  side,
  events,
  onGoToWar,
  onGoToEvent,
  children,
}: {
  campaign: Campaign;
  /** The one that it is part of. */
  war: War | undefined;
  /** The one whose colour it has, or 0. */
  side: number;
  /** All of them, in order. */
  events: readonly HistoricalEvent[];
  onGoToWar: (war: War) => void;
  onGoToEvent: (event: HistoricalEvent) => void;
  /** What plays it. */
  children: ReactNode;
}) {
  const { name, sideName, leaders, movements, result, calendar, source, reference } = campaign;
  const own = events.filter(({ slug }) => campaign.events.includes(slug));
  const hasDay = movements.some(({ departed, arrived }) => (departed.day ?? arrived.day) !== null);
  return (
    <>
      <h2>{name}</h2>
      <p>
        {t.campaign}, {formatDating(campaign)}
      </p>
      {children}
      <dl>
        {war && (
          <div>
            <dt>{t.eventWar}</dt>
            <dd>
              <button type="button" className="atlas-link" onClick={() => onGoToWar(war)}>
                {war.name}
              </button>
            </dd>
          </div>
        )}
        <div>
          <dt>{t.army}</dt>
          <dd>
            {side > 0 && <span className="atlas-side" style={{ background: sideColour(side) }} />}
            {sideName}
            {leaders && (
              <small>
                <br />
                {t.ledBy} {leaders}
              </small>
            )}
          </dd>
        </div>
        <div>
          <dt>{t.movements}</dt>
          <dd>
            <ol className="atlas-movements">
              {movements.map(({ name, departed, arrived, ...movement }) => (
                <li key={movement.start}>
                  {name && `${name}, `}
                  {formatDating({ first: departed, last: arrived, approximate: false, calendar })}
                  {movement.medium &&
                    movement.medium !== 'land' &&
                    `, ${t.medium[movement.medium]}`}
                  <small>
                    <br />
                    {movement.reference ? (
                      <a href={movement.reference}>{movement.source}</a>
                    ) : (
                      movement.source
                    )}
                    {movement.locator && `, ${movement.locator}`}
                  </small>
                </li>
              ))}
            </ol>
          </dd>
        </div>
        {own.length > 0 && (
          <div>
            <dt>{t.campaignEvents}</dt>
            {own.map((event) => (
              <dd key={event.slug}>
                <button type="button" className="atlas-link" onClick={() => onGoToEvent(event)}>
                  {event.name}
                </button>{' '}
                <small>{formatDating(event)}</small>
              </dd>
            ))}
          </div>
        )}
        {result && (
          <div>
            <dt>{t.result}</dt>
            <dd>{result}</dd>
          </div>
        )}
      </dl>
      <p>
        {t.approximateWay} {hasDay && calendar === 'julian' && t.julian}
      </p>
      <p>
        {t.editedSource} {reference ? <a href={reference}>{source}</a> : source}.
      </p>
    </>
  );
}
