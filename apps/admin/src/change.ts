import {
  type ChangeQuery,
  operations,
  type ProposedResourceQuery,
} from '@histograph/contracts/panel';
import { ask } from './api.ts';

type Read = NonNullable<ChangeQuery['proposedChange']>;
type ReadResource = Extract<Read, { __typename: 'ResourceChange' }>;
type Proposed = Extract<
  ProposedResourceQuery['proposedChange'],
  { __typename: 'ResourceChange' }
>['proposed'];
/** A change with all that it says. */
export type Change = Exclude<Read, ReadResource> | (ReadResource & { proposed: Proposed });
export type ChangeOf<Kind extends Change['__typename']> = Extract<Change, { __typename: Kind }>;

/** Null if there is none with that id. */
export async function readChange(id: string): Promise<Change | null> {
  const { proposedChange: change } = await ask(operations.Change, { id });
  if (change?.__typename !== 'ResourceChange') return change;
  // What a resource says goes apart: the API does not take a query with so many fields.
  const { proposedChange: resource } = await ask(operations.ProposedResource, { id });
  return resource?.__typename === 'ResourceChange' ? { ...change, ...resource } : null;
}

/**
 * What it is about, unless it is something new. While what adds it is only a proposal, the id of
 * that change goes instead of the slug.
 */
export function subjectOf(change: Change | null): { slug: string; name: string } | null {
  const slug = change?.slug ?? change?.addedBy;
  return change && slug ? { slug, name: change.name } : null;
}
