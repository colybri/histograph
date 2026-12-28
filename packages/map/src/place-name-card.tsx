import type { PlaceName, PlaceNameKind } from './data.ts';
import { formatPeriod, t } from './text.ts';

/** Who used a name, when, and what it refers to. */
export function PlaceNameCard({
  kind,
  placeName,
  year,
  states,
  onGo,
  onGoToCity,
}: {
  kind: PlaceNameKind;
  placeName: PlaceName;
  year: number;
  /** The ones of this year: only what is there leads to its card. */
  states: readonly { slug: string }[];
  onGo: (slug: string, year: number) => void;
  onGoToCity: (slug: string) => void;
}) {
  const { name, from, to, usedBy, refersTo, source, reference } = placeName;
  const link = ({ slug, name: linked }: { slug: string; name: string }) =>
    states.some((state) => state.slug === slug) ? (
      <button type="button" className="atlas-link" onClick={() => onGo(slug, year)}>
        {linked}
      </button>
    ) : (
      linked
    );
  return (
    <>
      <h2>{name}</h2>
      <p>
        {t.placeNameKind[kind]}, {formatPeriod(from, to)}
      </p>
      <dl>
        <div>
          <dt>{t.usedBy}</dt>
          <dd>{link(usedBy)}</dd>
        </div>
        {refersTo && (
          <div>
            <dt>{t.refersTo}</dt>
            <dd>
              {refersTo.kind === 'city' ? (
                <button
                  type="button"
                  className="atlas-link"
                  onClick={() => onGoToCity(refersTo.slug)}
                >
                  {refersTo.name}
                </button>
              ) : (
                link(refersTo)
              )}
            </dd>
          </div>
        )}
      </dl>
      <p>{t.approximatePoint}</p>
      <p>
        {t.editedSource} {reference ? <a href={reference}>{source}</a> : source}.
      </p>
    </>
  );
}
