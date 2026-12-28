import { battleAddress } from './address.ts';
import type { Campaign, EventParty, HistoricalEvent, War } from './data.ts';
import { formatDating, t } from './text.ts';

const ROLES = ['attacker', 'defender', 'signatory', 'mediator', 'other'] as const;

/** Who took part, by what they did. Without the roles that nobody had. */
export const byRole = (parties: readonly EventParty[]) =>
  ROLES.map((role) => ({ role, parties: parties.filter((party) => party.role === role) })).filter(
    (group) => group.parties.length > 0,
  );

/** Such as "Batalla terrestre y marítima". */
export const kindOf = ({ kind, forms }: HistoricalEvent): string =>
  [t.eventKind[kind], new Intl.ListFormat('es').format(forms.map((form) => t.battleForm[form]))]
    .filter(Boolean)
    .join(' ');

/** Only where the ground says something about what happened. */
export const hasPage = ({ kind }: HistoricalEvent): boolean =>
  kind === 'battle' || kind === 'siege';

/** What happened, when, where, between whom, and how it ended. */
export function EventCard({
  event,
  events,
  war,
  campaigns,
  year,
  states,
  onGo,
  onGoToCity,
  onGoToWar,
  onGoToCampaign,
  onGoToEvent,
}: {
  event: HistoricalEvent;
  /** All of them, in order. */
  events: readonly HistoricalEvent[];
  /** The one that it is part of. */
  war: War | undefined;
  /** The ones that it is part of. */
  campaigns: readonly Campaign[];
  year: number;
  /** The ones of this year: only what is there leads to its card. */
  states: readonly { slug: string }[];
  onGo: (slug: string, year: number) => void;
  onGoToCity: (slug: string) => void;
  onGoToWar: (war: War) => void;
  onGoToCampaign: (campaign: Campaign) => void;
  onGoToEvent: (event: HistoricalEvent) => void;
}) {
  const { name, first, last, calendar, place, parties, result, source, reference } = event;
  const siege = events.find(({ slug }) => slug === event.siege);
  const fights = events.filter((one) => one.siege === event.slug);
  const hasDay = first.day !== null || last.day !== null;
  return (
    <>
      <h2>{name}</h2>
      <p>
        {kindOf(event)}, {formatDating(event)}
      </p>
      {hasPage(event) && (
        <p>
          <a href={battleAddress(event.slug)}>{t.battlePage.seeDetail}</a>
        </p>
      )}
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
        {campaigns.length > 0 && (
          <div>
            <dt>{t.eventCampaigns}</dt>
            {campaigns.map((campaign) => (
              <dd key={campaign.slug}>
                <button
                  type="button"
                  className="atlas-link"
                  onClick={() => onGoToCampaign(campaign)}
                >
                  {campaign.name}
                </button>
              </dd>
            ))}
          </div>
        )}
        {siege && (
          <div>
            <dt>{t.eventSiege}</dt>
            <dd>
              <button type="button" className="atlas-link" onClick={() => onGoToEvent(siege)}>
                {siege.name}
              </button>
            </dd>
          </div>
        )}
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
        {fights.length > 0 && (
          <div>
            <dt>{t.siegeEvents}</dt>
            {fights.map((fight) => (
              <dd key={fight.slug}>
                <button type="button" className="atlas-link" onClick={() => onGoToEvent(fight)}>
                  {fight.name}
                </button>{' '}
                <small>{formatDating(fight)}</small>
              </dd>
            ))}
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
