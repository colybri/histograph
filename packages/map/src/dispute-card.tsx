import { type Dispute, inYear, type Party } from './data.ts';
import { formatPeriod, formatYear, t } from './text.ts';

/** Who holds a disputed land and who claims it in a year. It does not take sides. */
export function DisputeCard({
  dispute,
  year,
  lastYear,
  states,
  onGo,
}: {
  dispute: Dispute;
  year: number;
  /** The end of the map, which a dispute that goes on also reaches. */
  lastYear: number;
  /** The ones of this year: a party that is there leads to its card. */
  states: readonly { slug: string }[];
  onGo: (slug: string, year: number) => void;
}) {
  const { name, from, to, reference, source } = dispute;
  const period = to >= lastYear ? `${t.since} ${formatYear(from)}` : formatPeriod(from, to);
  return (
    <>
      <h2>{name}</h2>
      <p>
        {t.dispute}, {period}
      </p>
      <dl>
        {partiesOf(dispute, year).map(({ role, parties }) => (
          <div key={role}>
            <dt>{t[role]}</dt>
            <dd>
              {parties.map(({ name: party, state }, i) => (
                <span key={party}>
                  {i > 0 && ', '}
                  {state && states.some(({ slug }) => slug === state) ? (
                    <button type="button" className="atlas-link" onClick={() => onGo(state, year)}>
                      {party}
                    </button>
                  ) : (
                    party
                  )}
                </span>
              ))}
            </dd>
          </div>
        ))}
      </dl>
      <p>{t.disputeNeutral}</p>
      <p>
        {source ? t.disputeEditedSource : t.disputeSource}{' '}
        {reference ? <a href={reference}>{source ?? 'Wikipedia'}</a> : source}.
      </p>
    </>
  );
}

/** Without the roles that nobody has in that year. */
export function partiesOf(
  { parties }: Pick<Dispute, 'parties'>,
  year: number,
): { role: Party['role']; parties: Party[] }[] {
  return (['controls', 'claims'] as const)
    .map((role) => ({ role, parties: inYear(parties, year).filter((p) => p.role === role) }))
    .filter((group) => group.parties.length > 0);
}
