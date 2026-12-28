import type { StateCardQuery } from '@histograph/contracts';
import { Citations } from './citations.tsx';
import { t } from './text.ts';

type Card = NonNullable<StateCardQuery['entity']>;

/** What is said of a state, a city or a site, with where it comes from. */
export const Description = ({
  entity: { description, descriptionCitation },
}: {
  entity: Pick<Card, 'description' | 'descriptionCitation'>;
}) =>
  description && (
    <>
      <p className="atlas-description">{description}</p>
      {descriptionCitation && (
        <details>
          <summary>{t.descriptionSource}</summary>
          <Citations citations={[descriptionCitation]} />
        </details>
      )}
    </>
  );
