import type { StateCardQuery } from '@histograph/contracts';
import type { PlaceKind } from './data.ts';

type Card = NonNullable<StateCardQuery['entity']>;
type Relation = Card['relations'][number];

interface Props {
  entity: Pick<Card, 'name' | 'relations'>;
  year: number;
  /** Goes to a state in this year. */
  onGo: (slug: string, year: number) => void;
  onGoToCity: (slug: string, kind?: PlaceKind) => void;
}
/** The relations of a state or a city in a year, as rows of its card. */
export const Relations = ({ entity, year, onGo, onGoToCity }: Props) =>
  groupRelations(entity, year).map(({ label, relations }) => (
    <div key={label}>
      <dt>{label}</dt>
      <dd>
        {relations.map(({ entity: { slug, name, kind } }, i) => (
          <span key={slug}>
            {i > 0 && ', '}
            {kind === 'GROUP' ? (
              name
            ) : (
              <button
                type="button"
                className="atlas-link"
                onClick={() => {
                  if (kind === 'CITY') onGoToCity(slug);
                  else if (kind === 'SITE') onGoToCity(slug, 'sites');
                  else onGo(slug, year);
                }}
              >
                {name}
              </button>
            )}
          </span>
        ))}
      </dd>
    </div>
  ));

/** The ones of this year, with the same words together. */
export function groupRelations(
  { name, relations }: Props['entity'],
  year: number,
): { label: string; relations: Relation[] }[] {
  const current = relations.filter(
    ({ from, to, entity, typeCode }) =>
      from <= year &&
      to >= year &&
      // The heart of an empire has its name, and says nothing new.
      (typeCode !== 'part_of' || entity.name !== name),
  );
  return [...Map.groupBy(current, ({ label }) => label)].map(([label, group]) => ({
    label,
    relations: group,
  }));
}
