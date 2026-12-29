import { type EntityResourcesQuery, queries } from '@histograph/contracts';
import { formatPeriod, t } from './text.ts';
import { useCard } from './use-card.ts';

type Resource = NonNullable<EntityResourcesQuery['entity']>['resources'][number];

const KINDS = ['VIDEO', 'ARTICLE', 'MONOGRAPH', 'RECONSTRUCTION'] as const;
const LANGUAGE = 'es';
const languages = new Intl.DisplayNames(LANGUAGE, { type: 'language' });

/** Without a message when it fails: the rest of the card is still true. */
export function useResources(apiUrl: string, slug: string) {
  const answer = useCard(apiUrl, queries.EntityResources, { slug });
  return typeof answer === 'string' ? [] : byKind(answer.entity?.resources ?? []);
}

/** The ones of each kind, in the order in which someone put them. The empty ones are not there. */
export const byKind = (resources: readonly Resource[]) =>
  KINDS.map((kind) => ({
    title: t.resourceKinds[kind],
    resources: resources.filter((resource) => resource.kind === kind),
  })).filter(({ resources }) => resources.length > 0);

/** Nothing for a book that is not on the web. */
export const linkOf = ({ url, doi }: Pick<Resource, 'url' | 'doi'>): string | null =>
  url ?? (doi && `https://doi.org/${doi.split('/').map(encodeURIComponent).join('/')}`);

/** Who made it, where and when, and the rest of what helps to choose it. */
export function detailsOf(resource: Resource): string {
  const { authors, publisher, year, minutes, isbn, licence, from, to, language } = resource;
  return [
    authors,
    publisher,
    year,
    minutes && formatMinutes(minutes),
    // Whoever reads this page already expects its language.
    language && language !== LANGUAGE && languages.of(language),
    isbn && `ISBN ${isbn}`,
    licence,
    from !== null && to !== null && `${t.aboutYears} ${formatPeriod(from, to)}`,
  ]
    .filter(Boolean)
    .join(' · ');
}

function formatMinutes(minutes: number): string {
  const [hours, rest] = [Math.floor(minutes / 60), minutes % 60];
  return [hours && `${hours} h`, rest && `${rest} min`].filter(Boolean).join(' ');
}

/** Videos, articles and the like. They open in another tab, so that the map stays where it is. */
export const Resources = ({ resources }: { resources: readonly Resource[] }) => (
  <ul className="atlas-resources">
    {resources.map((resource) => {
      const link = linkOf(resource);
      return (
        <li key={resource.slug}>
          {link ? (
            <a href={link} target="_blank" rel="noopener noreferrer">
              <cite lang={resource.language ?? undefined}>{resource.title}</cite>
              <span className="atlas-hidden"> {t.newTab}</span>
            </a>
          ) : (
            <cite lang={resource.language ?? undefined}>{resource.title}</cite>
          )}
          <small>{detailsOf(resource)}</small>
        </li>
      );
    })}
  </ul>
);
