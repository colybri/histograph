import { FIRST_YEAR } from '@histograph/domain';
import { GraphQLError } from 'graphql';
import { BAD_INPUT, createBuilder } from './builder.ts';
import {
  type Citation,
  type City,
  citiesOf,
  type Entity,
  findEntity,
  type Relation,
  searchEntities,
  type Territory,
} from './entities.ts';

import {
  addMember,
  changeMember,
  findMember,
  listMembers,
  type Member,
  requireRole,
} from './members.ts';

const builder = createBuilder();

const YEAR =
  'Years are astronomical: 1 is AD 1, 0 is 1 BC and -26 is 27 BC. Both ends are included.';

const BorderPrecision = builder.enumType('BorderPrecision', {
  description: 'How exact the borders are, according to their source.',
  values: {
    APPROXIMATE: { value: 'approximate' },
    MODERATE: { value: 'moderate' },
    LEGAL: { value: 'legal' },
  },
} as const);

const RelationType = builder.enumType('RelationType', {
  values: {
    PART_OF: { value: 'part_of' },
    BELONGS_TO_GROUP: {
      value: 'belongs_to_group',
      description: 'The group is a name for independent states, such as the Warring States.',
    },
    VASSAL_OF: { value: 'vassal_of' },
    NOMINAL_VASSAL_OF: { value: 'nominal_vassal_of' },
    ALLIED_WITH: { value: 'allied_with' },
    PERSONAL_UNION_WITH: { value: 'personal_union_with' },
    LOCATED_IN: { value: 'located_in', description: 'From a city to the state that has it.' },
    CAPITAL_OF: { value: 'capital_of' },
  },
} as const);

const EntityKind = builder.enumType('EntityKind', {
  values: {
    POLITY: { value: 'polity', description: 'A state, or an empire made of several.' },
    GROUP: { value: 'group', description: 'A name for independent states.' },
    CITY: { value: 'city' },
  },
} as const);

const CitySince = builder.enumType('CitySince', {
  description: 'What is known of the first year of a city.',
  values: {
    FOUNDED: { value: 'founded' },
    RECORDED: { value: 'recorded', description: 'The oldest text that mentions it.' },
    OCCUPIED: { value: 'occupied', description: 'The start of a period with remains in it.' },
    PERSON: { value: 'person', description: 'Someone was born or died there.' },
    CAPITAL: { value: 'capital', description: 'It was already the capital of a state.' },
  },
} as const);

const CitationType = builder.objectRef<Citation>('Citation').implement({
  description: 'Where a fact comes from.',
  fields: (t) => ({
    locator: t.exposeString('locator', { description: 'The place inside the source.' }),
    title: t.exposeString('title'),
    url: t.exposeString('url'),
    license: t.exposeString('license'),
    attribution: t.exposeString('attribution'),
  }),
});

const TerritoryType = builder.objectRef<Territory>('Territory').implement({
  description: `The extent of a state while its borders did not change. ${YEAR}`,
  fields: (t) => ({
    from: t.exposeInt('from'),
    to: t.exposeInt('to'),
    areaKm2: t.exposeFloat('areaKm2'),
    borderPrecision: t.field({
      type: BorderPrecision,
      resolve: ({ borderPrecision }) => borderPrecision,
    }),
    citations: t.field({
      type: [CitationType],
      // Nearly always one.
      complexity: { field: 1, multiplier: 1 },
      resolve: ({ id }, _args, { loaders }) => loaders.citations.load(id),
    }),
  }),
});

const CityType = builder.objectRef<City & { id: string }>('City').implement({
  description: `What only cities have. ${YEAR}`,
  fields: (t) => ({
    longitude: t.exposeFloat('longitude'),
    latitude: t.exposeFloat('latitude'),
    since: t.field({ type: CitySince, resolve: ({ since }) => since }),
    citations: t.field({
      type: [CitationType],
      description: 'Where its first year comes from.',
      complexity: { field: 1, multiplier: 1 },
      resolve: ({ id }, _args, { loaders }) => loaders.citations.load(id),
    }),
  }),
});

const EntityType = builder.objectRef<Entity>('Entity');

const StateCity = builder.objectRef<Entity & { capital: boolean }>('StateCity').implement({
  fields: (t) => ({
    capital: t.exposeBoolean('capital'),
    entity: t.field({ type: EntityType, resolve: (city) => city }),
  }),
});

const StateCities = builder
  .objectRef<Awaited<ReturnType<typeof citiesOf>>>('StateCities')
  .implement({
    fields: (t) => ({
      total: t.exposeInt('total'),
      cities: t.field({
        type: [StateCity],
        complexity: { field: 0, multiplier: 1 },
        resolve: ({ cities }) => cities,
      }),
    }),
  });

const RelationObject = builder.objectRef<Relation>('Relation').implement({
  description: `A relation with another entity. ${YEAR}`,
  fields: (t) => ({
    type: t.field({
      type: RelationType,
      resolve: ({ type }) => type as (typeof RelationType)['$inferType'],
    }),
    inverse: t.exposeBoolean('inverse', {
      description: 'The relation goes from the other entity to this one: it is part of this one.',
    }),
    from: t.exposeInt('from'),
    to: t.exposeInt('to'),
    entity: t.field({
      type: EntityType,
      resolve: ({ other }, _args, { loaders }) => loaders.entity.load(other),
    }),
  }),
});

/** Checked here because the cost of the query grows with it. */
function page(first: number, max: number): number {
  if (first < 1 || first > max) {
    throw new GraphQLError(`"first" goes from 1 to ${max}`, { extensions: { code: BAD_INPUT } });
  }
  return first;
}
const MAX_PAGE = 200;

EntityType.implement({
  description: 'A state, a name that groups several, or a city.',
  fields: (t) => ({
    kind: t.field({ type: EntityKind, resolve: ({ kind }) => kind }),
    slug: t.exposeString('slug', { description: 'Identifies it in addresses.' }),
    name: t.exposeString('name', { description: 'In Spanish, or in English if there is none.' }),
    englishName: t.exposeString('englishName', { nullable: true }),
    wikidataId: t.exposeString('wikidataId', { nullable: true }),
    firstYear: t.int({
      nullable: true,
      description:
        'When its known territory begins, or the first year that is known of a city. Nothing for a group of states.',
      resolve: async ({ id, kind }, _args, { loaders }) =>
        kind === 'city'
          ? ((await loaders.city.load(id))?.from ?? null)
          : ((await loaders.territories.load(id)).at(0)?.from ?? null),
    }),
    lastYear: t.int({
      nullable: true,
      resolve: async ({ id, kind }, _args, { loaders }) =>
        kind === 'city'
          ? ((await loaders.city.load(id))?.to ?? null)
          : ((await loaders.territories.load(id)).at(-1)?.to ?? null),
    }),
    city: t.field({
      type: CityType,
      nullable: true,
      description: 'Nothing for a state.',
      resolve: async ({ id, kind }, _args, { loaders }) => {
        const city = kind === 'city' ? await loaders.city.load(id) : null;
        return city && { ...city, id };
      },
    }),
    cities: t.field({
      type: StateCities,
      nullable: true,
      description: 'The ones that a state has in a year, also in the states that it is made of.',
      args: {
        year: t.arg.int({ required: true }),
        first: t.arg.int({ defaultValue: 10 }),
      },
      // It is a query of its own for each state, so it weighs more than the fields that are not.
      complexity: ({ first }) => ({ field: 50, multiplier: first ?? 10 }),
      resolve: ({ id, kind }, { year, first }, { database }) => {
        if (kind === 'city') return null;
        if (year < FIRST_YEAR || year > 9998) {
          throw new GraphQLError('"year" is out of range', { extensions: { code: BAD_INPUT } });
        }
        return citiesOf(database, id, year, page(first ?? 10, MAX_PAGE));
      },
    }),
    largest: t.field({
      type: TerritoryType,
      nullable: true,
      description: 'The greatest extent that it had, for the first time.',
      resolve: async ({ id }, _args, { loaders }) =>
        (await loaders.territories.load(id)).reduce<Territory | null>(
          (largest, one) => (largest && largest.areaKm2 >= one.areaKm2 ? largest : one),
          null,
        ),
    }),
    territories: t.field({
      type: [TerritoryType],
      description: 'In order of time.',
      args: { first: t.arg.int({ defaultValue: MAX_PAGE }) },
      complexity: ({ first }) => ({ field: 1, multiplier: first ?? MAX_PAGE }),
      resolve: async ({ id }, { first }, { loaders }) =>
        (await loaders.territories.load(id)).slice(0, page(first ?? MAX_PAGE, MAX_PAGE)),
    }),
    relations: t.field({
      type: [RelationObject],
      description: 'In order of time. The cities of a state are apart, in `cities`.',
      args: { first: t.arg.int({ defaultValue: MAX_PAGE }) },
      complexity: ({ first }) => ({ field: 1, multiplier: first ?? MAX_PAGE }),
      resolve: async ({ id }, { first }, { loaders }) =>
        (await loaders.relations.load(id)).slice(0, page(first ?? MAX_PAGE, MAX_PAGE)),
    }),
  }),
});

const MemberRole = builder.enumType('MemberRole', {
  description: 'Each one can do what the ones before it can.',
  values: {
    READER: { value: 'reader', description: 'Sees the panel.' },
    EDITOR: { value: 'editor', description: 'Prepares changes.' },
    ADMIN: { value: 'admin', description: 'Publishes them, and manages the members.' },
  },
} as const);

const MemberType = builder.objectRef<Member>('Member').implement({
  description: 'Someone who can use the panel.',
  fields: (t) => ({
    id: t.exposeID('id'),
    name: t.exposeString('name'),
    email: t.exposeString('email'),
    role: t.field({ type: MemberRole, resolve: ({ role }) => role }),
    active: t.exposeBoolean('active', { description: 'Whether they can sign in.' }),
  }),
});

const AccessLink = builder
  .objectRef<{ member: Member; url: string; expiresAt: Date }>('AccessLink')
  .implement({
    description: 'Where a member chooses a password. It works once.',
    fields: (t) => ({
      member: t.field({ type: MemberType, resolve: ({ member }) => member }),
      url: t.exposeString('url'),
      expiresAt: t.string({ resolve: ({ expiresAt }) => expiresAt.toISOString() }),
    }),
  });

builder.queryType({
  fields: (t) => ({
    viewer: t.field({
      type: MemberType,
      nullable: true,
      description: 'Who is asking. Nothing for the public.',
      resolve: (_root, _args, { viewer }) => viewer && { ...viewer, active: true },
    }),
    members: t.field({
      type: [MemberType],
      description: 'Only for administrators.',
      resolve: (_root, _args, { viewer, database }) => {
        requireRole(viewer, 'admin');
        return listMembers(database);
      },
    }),
    version: t.string({
      description: 'Commit that this API was built from, or "development".',
      resolve: (_root, _args, context) => context.version,
    }),
    entity: t.field({
      type: EntityType,
      nullable: true,
      args: { slug: t.arg.string({ required: true }) },
      resolve: (_root, { slug }, { database }) => findEntity(database, slug),
    }),
    search: t.field({
      type: [EntityType],
      description: 'States and cities by their name, without minding accents or small typos.',
      args: {
        text: t.arg.string({ required: true }),
        first: t.arg.int({ defaultValue: 10 }),
      },
      complexity: ({ first }) => ({ field: 1, multiplier: first ?? 10 }),
      resolve: (_root, { text, first }, { database }) => {
        if (text.length > 100) {
          throw new GraphQLError('"text" is too long', { extensions: { code: BAD_INPUT } });
        }
        return searchEntities(database, text, page(first ?? 10, 50));
      },
    }),
  }),
});

builder.mutationType({
  description: 'All of these are only for administrators.',
  fields: (t) => ({
    addMember: t.field({
      type: AccessLink,
      args: {
        name: t.arg.string({ required: true }),
        email: t.arg.string({ required: true }),
        role: t.arg({ type: MemberRole, required: true }),
      },
      resolve: async (_root, args, { viewer, database, auth }) => {
        requireRole(viewer, 'admin');
        const member = await addMember(database, args);
        return { member, ...(await auth.createLink(member.id)) };
      },
    }),
    createAccessLink: t.field({
      type: AccessLink,
      description: 'For whoever forgets their password. It cancels the earlier links.',
      args: { memberId: t.arg.id({ required: true }) },
      resolve: async (_root, { memberId }, { viewer, database, auth }) => {
        requireRole(viewer, 'admin');
        const member = await findMember(database, memberId);
        if (!member.active) {
          throw new GraphQLError('The member is not active', { extensions: { code: BAD_INPUT } });
        }
        return { member, ...(await auth.createLink(member.id)) };
      },
    }),
    setMemberRole: t.field({
      type: MemberType,
      args: {
        memberId: t.arg.id({ required: true }),
        role: t.arg({ type: MemberRole, required: true }),
      },
      resolve: (_root, { memberId, role }, { viewer, database }) => {
        requireRole(viewer, 'admin');
        return changeMember(database, memberId, { role });
      },
    }),
    setMemberActive: t.field({
      type: MemberType,
      description: 'Opens or closes their access. Closing it ends their sessions.',
      args: {
        memberId: t.arg.id({ required: true }),
        active: t.arg.boolean({ required: true }),
      },
      resolve: (_root, { memberId, active }, { viewer, database }) => {
        requireRole(viewer, 'admin');
        return changeMember(database, memberId, { active });
      },
    }),
  }),
});

export const schema = builder.toSchema();
