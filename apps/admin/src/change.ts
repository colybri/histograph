import type { ChangeQuery } from '@histograph/contracts/panel';

/** A change with all that it says. */
export type Change = NonNullable<ChangeQuery['proposedChange']>;
export type ChangeOf<Kind extends Change['__typename']> = Extract<Change, { __typename: Kind }>;
