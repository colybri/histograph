import type { ChangeQuery } from '@histograph/contracts/panel';

/** A change with all that it says. */
export type Change = NonNullable<ChangeQuery['proposedChange']>;
export type ChangeOf<Kind extends Change['__typename']> = Extract<Change, { __typename: Kind }>;

/**
 * What it is about, unless it is something new. While what adds it is only a proposal, the id of
 * that change goes instead of the slug.
 */
export function subjectOf(change: Change | null): { slug: string; name: string } | null {
  const slug = change?.slug ?? change?.addedBy;
  return change && slug ? { slug, name: change.name } : null;
}
