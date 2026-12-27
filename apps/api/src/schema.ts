import { GraphQLError } from 'graphql';
import { BAD_INPUT, createBuilder } from './builder.ts';
import {
  type Citation,
  type Entity,
  findEntity,
  type Relation,
  searchEntities,
  type Territory,
} from './entities.ts';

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

const EntityType = builder.objectRef<Entity>('Entity');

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
  description: 'A state, or a name that groups several.',
  fields: (t) => ({
    slug: t.exposeString('slug', { description: 'Identifies it in addresses.' }),
    name: t.exposeString('name', { description: 'In Spanish, or in English if there is none.' }),
    englishName: t.exposeString('englishName', { nullable: true }),
    wikidataId: t.exposeString('wikidataId', { nullable: true }),
    firstYear: t.int({
      nullable: true,
      description: 'When its known territory begins. Nothing for a group of states.',
      resolve: async ({ id }, _args, { loaders }) =>
        (await loaders.territories.load(id)).at(0)?.from ?? null,
    }),
    lastYear: t.int({
      nullable: true,
      resolve: async ({ id }, _args, { loaders }) =>
        (await loaders.territories.load(id)).at(-1)?.to ?? null,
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
      description: 'In order of time.',
      args: { first: t.arg.int({ defaultValue: MAX_PAGE }) },
      complexity: ({ first }) => ({ field: 1, multiplier: first ?? MAX_PAGE }),
      resolve: async ({ id }, { first }, { loaders }) =>
        (await loaders.relations.load(id)).slice(0, page(first ?? MAX_PAGE, MAX_PAGE)),
    }),
  }),
});

builder.queryType({
  fields: (t) => ({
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
      description: 'States by their name, without minding accents or small typos.',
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

export const schema = builder.toSchema();
