import { FIRST_YEAR, type HistoricalDate } from '@histograph/domain';
import { type ApiKey, createApiKey, listApiKeys, revokeApiKey } from './api-keys.ts';
import type { RowError } from './batch-file.ts';
import { type Batch, batchStepsOf, findBatch, listBatches, stepBatch } from './batches.ts';
import { bordersOf, type LandChange, landChangeOf } from './borders.ts';
import { createBuilder } from './builder.ts';
import {
  type Campaign,
  type CampaignEvent,
  type CampaignMovement,
  eventsOfCampaign,
  findCampaign,
  listCampaigns,
  movementsOf,
} from './campaigns.ts';
import { type ChangeEvent, countLater, historyOf, stepChange, stepsOf } from './change-steps.ts';
import {
  bordersOfChange,
  type CampaignChange,
  type Change,
  type CityChange,
  type ColourChange,
  canDelete,
  canEdit,
  type DescriptionChange,
  type DisputeChange,
  deleteChange,
  type EventChange,
  findChange,
  type KindChange,
  type ListFilter,
  listBatchChanges,
  listChanges,
  type MergeChange,
  type NameChange,
  type PlaceNameChange,
  type RelationChange,
  type ResourceChange,
  type RouteChange,
  type StagesChange,
  type StateChange,
  saveCampaignChange,
  saveCityChange,
  saveColourChange,
  saveDescriptionChange,
  saveDisputeChange,
  saveEventChange,
  saveKindChange,
  saveMergeChange,
  saveNameChange,
  savePlaceNameChange,
  saveRelationChange,
  saveResourceChange,
  saveRouteChange,
  saveStagesChange,
  saveStateChange,
  saveWarChange,
  type WarChange,
} from './changes.ts';
import type { Citation } from './citation.ts';
import {
  bordersOfDispute,
  bordersOfDisputeChange,
  type Dispute,
  type DisputeParty,
  findDispute,
  listDisputes,
  partiesOfDispute,
  partiesOfDisputeChange,
} from './disputes.ts';
import {
  type City,
  citiesOf,
  type DatedName,
  type Entity,
  extentOf,
  findEntity,
  isPlace,
  type Relation,
  searchEntities,
  type Territory,
} from './entities.ts';
import { badInput } from './errors.ts';
import {
  type EventParty,
  findEvent,
  type HistoricalEvent,
  listEvents,
  partiesOfEvent,
  partiesOfEventChange,
} from './events.ts';
import {
  addMember,
  changeMember,
  findMember,
  listMembers,
  type Member,
  requireRole,
} from './members.ts';
import { mergeStates } from './merges.ts';
import { type Mismatch, mismatchesOf } from './mismatches.ts';
import { findPlaceName, listPlaceNames, type PlaceName } from './place-names.ts';
import { propose, requireProgram } from './proposals.ts';
import {
  addRelationType,
  deleteRelationType,
  listRelationTypes,
  type RelationKind,
} from './relation-types.ts';
import { findResource, listResources, type Resource, resourceOfChange } from './resources.ts';
import {
  addRouteSubtype,
  deleteRouteSubtype,
  listRouteSubtypes,
  type RouteSubtype,
} from './route-subtypes.ts';
import {
  figuresOfRoute,
  figuresOfRouteChange,
  findRoute,
  goodsOfRoute,
  goodsOfRouteChange,
  legsOfRoute,
  legsOfRouteChange,
  listRoutes,
  type Route,
  type RouteFigure,
  type RouteGood,
  type RouteLeg,
  type RouteState,
  type RouteStop,
  statesOfRoute,
  statesOfRouteChange,
  stopsOfRoute,
  stopsOfRouteChange,
} from './routes.ts';
import { MAX_DESCRIPTION, type Stage, stagesOfChange } from './stages.ts';
import { transferRegion } from './transfers.ts';
import { findWar, listWars, sidesOf, type War, type WarMember, type WarSide } from './wars.ts';

const builder = createBuilder();

const YEAR =
  'Years are astronomical: 1 is AD 1, 0 is 1 BC and -26 is 27 BC. Both ends are included.';

const MultiPolygonType = builder.scalarType('MultiPolygon', {
  description: 'Borders in GeoJSON: an object with "type" and "coordinates", in degrees.',
  serialize: (value) => value,
});
const LineStringType = builder.scalarType('LineString', {
  description: 'A line in GeoJSON: an object with "type" and "coordinates", in degrees.',
  serialize: (value) => value,
});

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
    OTHER: { value: 'other', description: 'One that members have added. `typeCode` says which.' },
  },
} as const);
type KnownType = (typeof RelationType)['$inferType'];
const KNOWN_TYPES: readonly KnownType[] = [
  'part_of',
  'belongs_to_group',
  'vassal_of',
  'nominal_vassal_of',
  'allied_with',
  'personal_union_with',
  'located_in',
  'capital_of',
];
const knownType = (code: string): KnownType => KNOWN_TYPES.find((type) => type === code) ?? 'other';
const OLD_TYPE = 'Use `typeCode`: members can add types.';
const TYPE_CODE = 'One of the codes in `relationTypes`, such as "vassal_of".';

const EntityKind = builder.enumType('EntityKind', {
  values: {
    POLITY: { value: 'polity', description: 'A state, or an empire made of several.' },
    GROUP: { value: 'group', description: 'A name for independent states.' },
    REGION: {
      value: 'region',
      description: 'A part of a state, such as a county. It can go from one state to another.',
    },
    CITY: { value: 'city' },
    SITE: {
      value: 'site',
      description: 'A place with remains that is not a city, such as a necropolis or a mine.',
    },
  },
} as const);

const CitySince = builder.enumType('CitySince', {
  description: 'What is known of the first year of a city or of a site.',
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
  description: `What only cities and sites have. ${YEAR}`,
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

const ColourType = builder.objectRef<Pick<Entity, 'hue' | 'shade'>>('Colour').implement({
  description:
    'How the map paints a state. The members of an empire take its hue, and differ in shade.',
  fields: (t) => ({
    hue: t.exposeInt('hue', { description: 'From 0 to 11.' }),
    shade: t.exposeInt('shade', {
      description: 'From 0 to 2. It only shows while the state is part of an empire.',
    }),
  }),
});

const StageType = builder.objectRef<Stage>('Stage').implement({
  description: `A name with its years in the history of a state, such as the Republic in the one of Rome. ${YEAR}`,
  fields: (t) => ({
    name: t.exposeString('name', { description: 'In Spanish.' }),
    englishName: t.exposeString('englishName'),
    from: t.exposeInt('from'),
    to: t.exposeInt('to'),
    description: t.exposeString('description', {
      nullable: true,
      description: 'What happened in it, in Spanish.',
    }),
    parent: t.exposeInt('parent', {
      nullable: true,
      description: 'The position in the list, from 0, of the one that it is inside of.',
    }),
    citation: t.field({
      type: CitationType,
      nullable: true,
      description: 'Nothing in a change, whose source is its own.',
      resolve: ({ citation }) => citation,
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
      deprecationReason: OLD_TYPE,
      resolve: ({ type }) => knownType(type),
    }),
    typeCode: t.exposeString('type', { description: TYPE_CODE }),
    label: t.exposeString('label', {
      description: 'What this entity is for the other, in Spanish: "Vasallo de" or "Sus vasallos".',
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
    throw badInput(`"first" goes from 1 to ${max}`);
  }
  return first;
}
const MAX_PAGE = 200;

function checkYear(year: number): number {
  if (year < FIRST_YEAR || year > 9998) throw badInput('"year" is out of range');
  return year;
}

const DatedNameType = builder.objectRef<DatedName>('DatedName').implement({
  description: 'A name with its years.',
  fields: (t) => ({
    language: t.exposeString('lang', { description: '"es" or "en".' }),
    name: t.exposeString('name'),
    from: t.exposeInt('from', { nullable: true, description: 'Nothing if it always had it.' }),
    to: t.exposeInt('to', { nullable: true, description: 'Nothing if it never lost it.' }),
  }),
});

const ResourceKindType = builder.enumType('ResourceKind', {
  values: {
    VIDEO: { value: 'video' },
    ARTICLE: { value: 'article' },
    MONOGRAPH: { value: 'monograph' },
    RECONSTRUCTION: { value: 'reconstruction', description: 'A 3D reconstruction.' },
  },
} as const);
const PUBLISHER =
  'The channel of a video, the journal of an article, the publisher of a monograph or the institution of a reconstruction.';
const LANGUAGE = 'A code of ISO 639, such as "es".';
const POSITION = 'Its place in its section. The ones without it go after the others.';
const ResourceCardType = builder.objectRef<Resource['entities'][number]>('ResourceCard').implement({
  fields: (t) => ({
    slug: t.exposeString('slug'),
    name: t.exposeString('name', { description: 'In Spanish, or in English if there is none.' }),
  }),
});
const ResourceType = builder.objectRef<Resource>('Resource').implement({
  description: 'Something to watch or to read about what is on the map.',
  fields: (t) => ({
    slug: t.exposeString('slug', {
      nullable: true,
      description: 'Nothing for one that is only proposed.',
    }),
    kind: t.field({ type: ResourceKindType, resolve: ({ kind }) => kind }),
    title: t.exposeString('title', { description: 'As it was published, in its language.' }),
    url: t.exposeString('url', {
      nullable: true,
      description: 'Only a monograph, or an article with a DOI, can be without it.',
    }),
    authors: t.exposeString('authors', { nullable: true }),
    year: t.exposeInt('year', { nullable: true, description: 'When it was published.' }),
    language: t.exposeString('language', { nullable: true, description: LANGUAGE }),
    publisher: t.exposeString('publisher', { nullable: true, description: PUBLISHER }),
    minutes: t.exposeInt('minutes', { nullable: true, description: 'How long a video is.' }),
    doi: t.exposeString('doi', {
      nullable: true,
      description: 'Of an article, such as "10.1000/182", without the address of doi.org.',
    }),
    isbn: t.exposeString('isbn', { nullable: true, description: 'Of a monograph.' }),
    licence: t.exposeString('licence', { nullable: true, description: 'Of a reconstruction.' }),
    position: t.exposeInt('position', { nullable: true, description: POSITION }),
    from: t.exposeInt('from', {
      nullable: true,
      description: `The first year that it is about. Nothing for all the ones of its cards. ${YEAR}`,
    }),
    to: t.exposeInt('to', { nullable: true }),
    entities: t.expose('entities', {
      type: [ResourceCardType],
      description: 'The cards that have it.',
    }),
  }),
});

EntityType.implement({
  description: 'A state, a region, a name that groups several states, a city or a site.',
  fields: (t) => ({
    kind: t.field({ type: EntityKind, resolve: ({ kind }) => kind }),
    slug: t.exposeString('slug', { description: 'Identifies it in addresses.' }),
    name: t.exposeString('name', { description: 'In Spanish, or in English if there is none.' }),
    englishName: t.exposeString('englishName', { nullable: true }),
    wikidataId: t.exposeString('wikidataId', { nullable: true }),
    isCulture: t.exposeBoolean('isCulture', {
      description:
        'An archaeological culture: a state whose name and borders come from its remains.',
    }),
    description: t.exposeString('description', { nullable: true, description: 'In Spanish.' }),
    descriptionCitation: t.field({
      type: CitationType,
      nullable: true,
      description: 'Where the description comes from.',
      resolve: ({ id, description }, _args, { loaders }) =>
        description === null ? null : loaders.descriptionCitation.load(id),
    }),
    colour: t.field({
      type: ColourType,
      nullable: true,
      description: 'Only of a state.',
      resolve: (entity) => (entity.kind === 'polity' ? entity : null),
    }),
    firstYear: t.int({
      nullable: true,
      description:
        'When its known territory begins, or the first year that is known of a city or of a site. Nothing for a group of states.',
      resolve: async ({ id, kind }, _args, { loaders }) =>
        isPlace({ kind })
          ? ((await loaders.city.load(id))?.from ?? null)
          : ((await loaders.territories.load(id)).at(0)?.from ?? null),
    }),
    lastYear: t.int({
      nullable: true,
      resolve: async ({ id, kind }, _args, { loaders }) =>
        isPlace({ kind })
          ? ((await loaders.city.load(id))?.to ?? null)
          : ((await loaders.territories.load(id)).at(-1)?.to ?? null),
    }),
    city: t.field({
      type: CityType,
      nullable: true,
      description: 'Nothing for a state.',
      resolve: async ({ id, kind }, _args, { loaders }) => {
        const city = isPlace({ kind }) ? await loaders.city.load(id) : null;
        return city && { ...city, id };
      },
    }),
    sites: t.field({
      type: StateCities,
      nullable: true,
      description: 'The same as `cities`, with its sites.',
      args: {
        year: t.arg.int({ required: true }),
        first: t.arg.int({ defaultValue: 10 }),
      },
      complexity: ({ first }) => ({ field: 50, multiplier: first ?? 10 }),
      resolve: (entity, { year, first }, { database }) => {
        if (isPlace(entity)) return null;
        const many = page(first ?? 10, MAX_PAGE);
        return citiesOf(database, entity.id, checkYear(year), many, 'site');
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
        if (isPlace({ kind })) return null;
        return citiesOf(database, id, checkYear(year), page(first ?? 10, MAX_PAGE));
      },
    }),
    borders: t.field({
      type: MultiPolygonType,
      nullable: true,
      description: 'The ones of a state in a year.',
      args: { year: t.arg.int({ required: true }) },
      // Up to 150 KB, and one query for each state.
      complexity: 100,
      resolve: ({ id, kind }, { year }, { database }) =>
        isPlace({ kind }) ? null : bordersOf(database, id, checkYear(year)),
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
    extent: t.field({
      type: ['Float'],
      nullable: true,
      description:
        'West, south, east and north of all the borders that it has had, in degrees. The east goes past 180 if it crosses the antimeridian.',
      resolve: ({ id }, _args, { database }) => extentOf(database, id),
    }),
    territories: t.field({
      type: [TerritoryType],
      description: 'In order of time.',
      args: { first: t.arg.int({ defaultValue: MAX_PAGE }) },
      complexity: ({ first }) => ({ field: 1, multiplier: first ?? MAX_PAGE }),
      resolve: async ({ id }, { first }, { loaders }) =>
        (await loaders.territories.load(id)).slice(0, page(first ?? MAX_PAGE, MAX_PAGE)),
    }),
    names: t.field({
      type: [DatedNameType],
      description: 'What it was called over time, first in Spanish and then in English.',
      resolve: ({ id }, _args, { loaders }) => loaders.names.load(id),
    }),
    stages: t.field({
      type: [StageType],
      description: 'Only of a state. The ones with the same parent never share a year.',
      resolve: ({ id }, _args, { loaders }) => loaders.stages.load(id),
    }),
    resources: t.field({
      type: [ResourceType],
      description:
        'What there is to watch or to read about it, by kind and in the order of its card.',
      complexity: { field: 1, multiplier: 20 },
      resolve: ({ id }, _args, { loaders }) => loaders.resources.load(id),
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

const ChangeStatus = builder.enumType('ChangeStatus', {
  values: {
    DRAFT: { value: 'draft', description: 'Its author is still working on it.' },
    REVIEW: { value: 'review' },
    PUBLISHED: { value: 'published' },
    REJECTED: { value: 'rejected' },
    UNDONE: { value: 'undone', description: 'It was published, and it no longer is.' },
  },
} as const);

const ChangeStep = builder.enumType('ChangeStep', {
  description: 'What moves a change from one status to another.',
  values: {
    SUBMIT: { value: 'submit', description: 'To review.' },
    REOPEN: { value: 'reopen', description: 'Back to a draft.' },
    REJECT: { value: 'reject', description: 'It needs a note that says why.' },
    PUBLISH: { value: 'publish' },
    UNDO: { value: 'undo', description: 'Takes it off the map.' },
  },
} as const);

const ChangeProblem = builder.enumType('ChangeProblem', {
  description: 'Why a published change is not on the map.',
  values: {
    NO_LAND: { value: 'no_land', description: 'All that it draws is sea.' },
    NO_ENTITY: { value: 'no_entity', description: 'What it changes is no longer on the map.' },
    NO_YEARS: { value: 'no_years', description: 'Its years are after the end of the map.' },
    FAILED: { value: 'failed' },
  },
} as const);

const ChangeEventType = builder.objectRef<ChangeEvent>('ChangeEvent').implement({
  fields: (t) => ({
    step: t.field({ type: ChangeStep, resolve: ({ step }) => step }),
    author: t.exposeString('author'),
    note: t.exposeString('note'),
    at: t.string({ resolve: ({ at }) => at.toISOString() }),
  }),
});

const ChangeType = builder.interfaceRef<Change>('Change').implement({
  description: `What a member proposes. ${YEAR}`,
  resolveType: ({ kind }) =>
    ({
      ...{ state: 'StateChange', city: 'CityChange', relation: 'RelationChange' },
      ...{ name: 'NameChange', colour: 'ColourChange', dispute: 'DisputeChange' },
      ...{ stages: 'StagesChange', kind: 'KindChange', merge: 'MergeChange' },
      description: 'DescriptionChange',
      resource: 'ResourceChange',
      ...{ placeName: 'PlaceNameChange', route: 'RouteChange', event: 'EventChange' },
      war: 'WarChange',
      campaign: 'CampaignChange',
    })[kind],
  fields: (t) => ({
    id: t.exposeID('id'),
    status: t.field({ type: ChangeStatus, resolve: ({ status }) => status }),
    author: t.exposeString('authorName'),
    apiKey: t.exposeString('apiKeyName', {
      nullable: true,
      description: 'The name of the key that sent it. Nothing if it comes from the panel.',
    }),
    updatedAt: t.string({ resolve: ({ updatedAt }) => updatedAt.toISOString() }),
    editable: t.boolean({
      description: 'Whether the one who asks can edit it.',
      resolve: (change, _args, { viewer }) => canEdit(viewer, change),
    }),
    deletable: t.boolean({ resolve: (change, _args, { viewer }) => canDelete(viewer, change) }),
    steps: t.field({
      type: [ChangeStep],
      description: 'What the one who asks can do with it now.',
      resolve: (change, _args, { viewer }) => stepsOf(viewer, change),
    }),
    updating: t.exposeBoolean('updating', {
      description: 'Whether the map does not show yet what the status says.',
    }),
    problem: t.field({
      type: ChangeProblem,
      nullable: true,
      resolve: ({ problem }) => problem,
    }),
    history: t.field({
      type: [ChangeEventType],
      // One query for each change.
      complexity: 50,
      resolve: ({ id }, _args, { database }) => historyOf(database, id),
    }),
    laterChanges: t.int({
      description:
        'How many later published changes say something else about the same. Undoing this one leaves them as they are.',
      complexity: 50,
      resolve: (change, _args, { database }) => countLater(database, change),
    }),
    batchId: t.exposeID('batchId', {
      nullable: true,
      description: 'The file or the transfer that it came in.',
    }),
    batchRow: t.exposeInt('batchRow', { nullable: true }),
    slug: t.exposeString('slug', {
      nullable: true,
      description: 'Of what changes. Nothing if it is not on the map yet.',
    }),
    addedBy: t.exposeID('addedBy', {
      nullable: true,
      description:
        'The change that adds what this one is about, if it is not on the map yet. It goes instead of its slug.',
    }),
    name: t.exposeString('name'),
    from: t.exposeInt('from'),
    to: t.exposeInt('to'),
    sourceTitle: t.exposeString('sourceTitle'),
    sourceUrl: t.exposeString('sourceUrl', { nullable: true }),
    locator: t.exposeString('locator', { description: 'The place inside the source.' }),
    note: t.exposeString('note'),
  }),
});

const MismatchProblem = builder.enumType('MismatchProblem', {
  values: {
    LEFT_OUT: { value: 'left_out', description: 'The state has the region, but not all its land.' },
    OF_ANOTHER: { value: 'of_another', description: 'The region belongs to another state.' },
  },
} as const);
const BorderMismatch = builder.objectRef<Mismatch>('BorderMismatch').implement({
  fields: (t) => ({
    name: t.exposeString('name', {
      description: 'Of the region or, if it is the one that changes, of its state.',
    }),
    problem: t.field({ type: MismatchProblem, resolve: ({ problem }) => problem }),
    from: t.exposeInt('from'),
    to: t.exposeInt('to'),
  }),
});

const LandChangeType = builder.objectRef<LandChange>('LandChange').implement({
  description:
    'What some borders would do to the ones that the map has in a year. The sea is not taken off yet.',
  fields: (t) => ({
    before: t.field({ type: MultiPolygonType, resolve: ({ before }) => before }),
    gained: t.field({ type: MultiPolygonType, nullable: true, resolve: ({ gained }) => gained }),
    lost: t.field({ type: MultiPolygonType, nullable: true, resolve: ({ lost }) => lost }),
    gainedKm2: t.exposeFloat('gainedKm2'),
    lostKm2: t.exposeFloat('lostKm2'),
  }),
});

const ONLY_NEW = 'Only if it is not on the map yet.';
const StateChangeType = builder.objectRef<StateChange>('StateChange').implement({
  description: 'In those years, the state or the region had these borders.',
  interfaces: [ChangeType],
  fields: (t) => ({
    isRegion: t.boolean({ resolve: ({ entityKind }) => entityKind === 'region' }),
    isCulture: t.exposeBoolean('isCulture'),
    newDescription: t.exposeString('newDescription', { nullable: true, description: ONLY_NEW }),
    englishName: t.exposeString('englishName', { nullable: true, description: ONLY_NEW }),
    wikidataId: t.exposeString('wikidataId', { nullable: true, description: ONLY_NEW }),
    borderPrecision: t.field({
      type: BorderPrecision,
      resolve: ({ borderPrecision }) => borderPrecision,
    }),
    areaKm2: t.exposeFloat('areaKm2'),
    borders: t.field({
      type: MultiPolygonType,
      complexity: 100,
      resolve: ({ id }, _args, { database }) => bordersOfChange(database, id),
    }),
    landChange: t.field({
      type: LandChangeType,
      nullable: true,
      description:
        'Against the borders that the map has now in a year. Nothing if it has none, or the change is already on the map.',
      args: { year: t.arg.int({ required: true }) },
      complexity: 100,
      resolve: ({ id, applied }, { year }, { database }) =>
        applied ? null : landChangeOf(database, id, checkYear(year)),
    }),
    mismatches: t.field({
      type: [BorderMismatch],
      description: 'Where these borders and the regions of the states do not match. The first 20.',
      complexity: 100,
      resolve: (change, _args, { database }) => mismatchesOf(database, change),
    }),
  }),
});
builder.objectRef<CityChange>('CityChange').implement({
  description: 'The city or the site was there in those years.',
  interfaces: [ChangeType],
  fields: (t) => ({
    isSite: t.boolean({ resolve: ({ entityKind }) => entityKind === 'site' }),
    newDescription: t.exposeString('newDescription', { nullable: true, description: ONLY_NEW }),
    englishName: t.exposeString('englishName', { nullable: true, description: ONLY_NEW }),
    wikidataId: t.exposeString('wikidataId', { nullable: true, description: ONLY_NEW }),
    longitude: t.exposeFloat('longitude'),
    latitude: t.exposeFloat('latitude'),
    since: t.field({ type: CitySince, resolve: ({ since }) => since }),
  }),
});
builder.objectRef<RelationChange>('RelationChange').implement({
  description: 'In those years, the entity had, or did not have, this relation with another.',
  interfaces: [ChangeType],
  fields: (t) => ({
    type: t.field({
      type: RelationType,
      deprecationReason: OLD_TYPE,
      resolve: ({ type }) => knownType(type),
    }),
    typeCode: t.exposeString('type', { description: TYPE_CODE }),
    typeName: t.exposeString('typeName', { description: 'In Spanish.' }),
    holds: t.exposeBoolean('holds', {
      description: 'False to take from the map a relation that did not exist.',
    }),
    objectSlug: t.exposeString('objectSlug', {
      nullable: true,
      description: 'Nothing if the other entity is no longer on the map.',
    }),
    objectName: t.exposeString('objectName'),
  }),
});

const GENERAL =
  'It is what the whole state or region is called, whatever the name of each year. The map does not use it.';

builder.objectRef<NameChange>('NameChange').implement({
  description: 'In those years, it had these names.',
  interfaces: [ChangeType],
  fields: (t) => ({
    newName: t.exposeString('newName', {
      nullable: true,
      description: 'In Spanish. Nothing if it does not change, like the next one.',
    }),
    newEnglishName: t.exposeString('newEnglishName', { nullable: true }),
    isGeneral: t.exposeBoolean('isGeneral', { description: GENERAL }),
  }),
});
builder.objectRef<KindChange>('KindChange').implement({
  description:
    'In all its years, it is a region and not a state, or the other way round. Or it is, or not, an archaeological culture.',
  interfaces: [ChangeType],
  fields: (t) => ({
    isRegion: t.boolean({ resolve: ({ newKind }) => newKind === 'region' }),
    isCulture: t.exposeBoolean('newCulture'),
  }),
});
builder.objectRef<DescriptionChange>('DescriptionChange').implement({
  description: 'What the map says of a state, a region, a city or a site.',
  interfaces: [ChangeType],
  fields: (t) => ({
    description: t.exposeString('description', {
      nullable: true,
      description: 'In Spanish. Nothing to take it away.',
    }),
  }),
});
builder.objectRef<MergeChange>('MergeChange').implement({
  description:
    'It leaves the map, and another one takes its borders, its names and its links in the years that it did not have.',
  interfaces: [ChangeType],
  fields: (t) => ({
    intoSlug: t.exposeString('intoSlug', { nullable: true }),
    intoName: t.exposeString('intoName'),
  }),
});
builder.objectRef<ColourChange>('ColourChange').implement({
  description: 'The colour of a state in all its years, which are the ones of the change.',
  interfaces: [ChangeType],
  fields: (t) => ({
    colour: t.field({ type: ColourType, resolve: (change) => change }),
  }),
});

const PlaceNameKind = builder.enumType('PlaceNameKind', {
  values: {
    TOPONYM: { value: 'toponym', description: 'Of a place.' },
    ETHNONYM: { value: 'ethnonym', description: 'Of a people.' },
  },
} as const);
const USED_BY = 'The slug of the state that used the name.';
const REFERS_TO = 'The slug of the city or the region that it refers to, if it is known.';
const PlaceNameType = builder.objectRef<PlaceName>('PlaceName').implement({
  description: `A name in an approximate point, without borders. ${YEAR}`,
  fields: (t) => ({
    slug: t.exposeString('slug'),
    kind: t.field({ type: PlaceNameKind, resolve: ({ kind }) => kind }),
    name: t.exposeString('name', { description: 'In Spanish.' }),
    englishName: t.exposeString('englishName', { nullable: true }),
    from: t.exposeInt('from'),
    to: t.exposeInt('to'),
    longitude: t.exposeFloat('longitude'),
    latitude: t.exposeFloat('latitude'),
    usedBySlug: t.exposeString('usedBySlug', { description: USED_BY }),
    usedByName: t.exposeString('usedByName', { description: 'In Spanish.' }),
    refersToSlug: t.exposeString('refersToSlug', { nullable: true, description: REFERS_TO }),
    refersToName: t.exposeString('refersToName', { nullable: true, description: 'In Spanish.' }),
  }),
});
builder.objectRef<PlaceNameChange>('PlaceNameChange').implement({
  description:
    'A place or a people was called so in those years. It replaces all that the map has of that name.',
  interfaces: [ChangeType],
  fields: (t) => ({
    placeKind: t.field({ type: PlaceNameKind, resolve: ({ placeKind }) => placeKind }),
    placeName: t.exposeString('placeName', { description: 'In Spanish.' }),
    placeEnglishName: t.exposeString('placeEnglishName', { nullable: true }),
    longitude: t.exposeFloat('longitude'),
    latitude: t.exposeFloat('latitude'),
    usedBySlug: t.exposeString('usedBySlug', {
      nullable: true,
      description: `${USED_BY} Nothing if it is no longer on the map.`,
    }),
    usedByName: t.exposeString('usedByName', { description: 'In Spanish.' }),
    refersToSlug: t.exposeString('refersToSlug', { nullable: true, description: REFERS_TO }),
    refersToName: t.exposeString('refersToName', { nullable: true, description: 'In Spanish.' }),
    holds: t.exposeBoolean('placeHolds', {
      description: 'False to take the name from the map.',
    }),
  }),
});

builder.objectRef<ResourceChange>('ResourceChange').implement({
  description:
    'It replaces all that the cards have of the resource. Without years of its own, the ones of the change are the ones of its cards.',
  interfaces: [ChangeType],
  fields: (t) => ({
    resourceKind: t.field({ type: ResourceKindType, resolve: ({ resourceKind }) => resourceKind }),
    holds: t.exposeBoolean('resourceHolds', {
      description: 'False to take the resource from the cards.',
    }),
    proposed: t.field({
      type: ResourceType,
      complexity: 50,
      resolve: ({ id }, _args, { database }) => resourceOfChange(database, id),
    }),
  }),
});

const RouteKindType = builder.enumType('RouteKind', {
  values: {
    TRADE: { value: 'trade', description: 'Trade and economy.' },
    MILITARY: {
      value: 'military',
      description: 'Such as a supply line. The way of an army is a campaign.',
    },
    EXPLORATION: { value: 'exploration', description: 'Exploration and discovery.' },
    MIGRATION: { value: 'migration', description: 'Movements of people.' },
    CULTURAL: { value: 'cultural', description: 'Of culture, religion or pilgrimage.' },
    ROAD: {
      value: 'road',
      description: 'All that is transport and communication: a road, a railway, a canal.',
    },
    RIVER: {
      value: 'river',
      description: 'It is not a route and has no class. The only one that can have no states.',
    },
  },
} as const);
const RouteSubtypeType = builder.objectRef<RouteSubtype>('RouteSubtype').implement({
  description: 'What a route can be inside its class.',
  fields: (t) => ({
    code: t.exposeString('code'),
    kind: t.field({ type: RouteKindType, resolve: ({ kind }) => kind }),
    name: t.exposeString('name', { description: 'In Spanish: "Trashumancia".' }),
    custom: t.exposeBoolean('custom', { description: 'Whether a member added it.' }),
  }),
});
const LegMedium = builder.enumType('LegMedium', {
  description: 'What a leg goes over.',
  values: {
    LAND: { value: 'land' },
    SEA: { value: 'sea' },
    RIVER: { value: 'river' },
    RAIL: { value: 'rail' },
  },
} as const);
const LegCertainty = builder.enumType('LegCertainty', {
  description: 'How much is known of where a leg went.',
  values: {
    KNOWN: { value: 'known' },
    APPROXIMATE: { value: 'approximate' },
    SUPPOSED: { value: 'supposed', description: 'It may not have been there.' },
  },
} as const);
const LegDirection = builder.enumType('LegDirection', {
  values: {
    FORWARD: { value: 'forward', description: 'As its line is drawn.' },
    BACKWARD: { value: 'backward' },
    BOTH: { value: 'both' },
    NONE: { value: 'none', description: 'Nobody has said it, or it does not matter.' },
  },
} as const);
const CalendarType = builder.enumType('Calendar', {
  values: { JULIAN: { value: 'julian' }, GREGORIAN: { value: 'gregorian' } },
} as const);
const EventDateType = builder.objectRef<HistoricalDate>('EventDate').implement({
  description: `As exact as its source. ${YEAR}`,
  fields: (t) => ({
    year: t.exposeInt('year'),
    month: t.exposeInt('month', { nullable: true, description: MONTH }),
    day: t.exposeInt('day', { nullable: true }),
  }),
});
const MovementSourceType = builder
  .objectRef<NonNullable<CampaignMovement['source']>>('MovementSource')
  .implement({
    fields: (t) => ({
      title: t.exposeString('title'),
      url: t.exposeString('url', { nullable: true }),
      locator: t.exposeString('locator'),
    }),
  });
const ParticipantRoleType = builder.enumType('ParticipantRole', {
  description: 'What someone had to do with a route.',
  values: {
    CONTROLLED: { value: 'controlled' },
    BUILT: { value: 'built' },
    PROMOTED: { value: 'promoted', description: 'Paid for it, or ordered it.' },
    TRAVELLED: { value: 'travelled', description: 'Went along it, or led the ones who did.' },
    SUFFERED: { value: 'suffered', description: 'Taken along it by force.' },
  },
} as const);
const StopRoleType = builder.enumType('StopRole', {
  values: {
    ORIGIN: { value: 'origin' },
    STOP: { value: 'stop' },
    DESTINATION: { value: 'destination' },
  },
} as const);
const BRANCH = 'In Spanish. The legs with the same one go together, like the ways of a pilgrimage.';
const STAGE = 'The part of the route that it is of, in Spanish: "Regreso".';
const LEG_SOURCE = 'Nothing if it is the one of the route.';
const JOURNEY =
  'Whether it advances, like a voyage, instead of being in use for some years. Then its legs have dates.';
const ROUTE_CALENDAR = 'The one of the dates of its legs and its stops.';
const IMPORTANCE = 'How thick the map draws it: 1 the least, and 3 the most.';
const RouteLegType = builder.objectRef<RouteLeg>('RouteLeg').implement({
  description: `A part of the route, in some of its years. ${YEAR}`,
  fields: (t) => ({
    line: t.field({ type: LineStringType, resolve: ({ line }) => line }),
    from: t.exposeInt('from'),
    to: t.exposeInt('to'),
    medium: t.field({ type: LegMedium, resolve: ({ medium }) => medium }),
    certainty: t.field({ type: LegCertainty, resolve: ({ certainty }) => certainty }),
    direction: t.field({ type: LegDirection, resolve: ({ direction }) => direction }),
    importance: t.exposeInt('importance', { description: IMPORTANCE }),
    branch: t.exposeString('branch', { nullable: true, description: BRANCH }),
    stage: t.exposeString('stage', { nullable: true, description: STAGE }),
    departed: t.field({
      type: EventDateType,
      nullable: true,
      description: 'Only in a journey.',
      resolve: ({ departed }) => departed,
    }),
    arrived: t.field({
      type: EventDateType,
      nullable: true,
      description: 'Only in a journey.',
      resolve: ({ arrived }) => arrived,
    }),
    source: t.field({
      type: MovementSourceType,
      nullable: true,
      description: LEG_SOURCE,
      resolve: ({ source }) => source,
    }),
  }),
});
const RouteStateType = builder.objectRef<RouteState>('RouteState').implement({
  description: `Who took part in the route: a state, or a person or a people by their name. ${YEAR}`,
  fields: (t) => ({
    slug: t.exposeString('slug', {
      nullable: true,
      description: 'Nothing if it is not a state, or if it is no longer on the map.',
    }),
    addedBy: t.exposeID('addedBy', {
      nullable: true,
      description:
        'The change that adds it, if it is not on the map yet. It goes instead of its slug.',
    }),
    name: t.exposeString('name', { description: 'In Spanish.' }),
    isNamed: t.exposeBoolean('isNamed', { description: 'It is only a name, and not a state.' }),
    role: t.field({
      type: ParticipantRoleType,
      nullable: true,
      description: 'Nothing if nobody has said it: it had the route, or used it.',
      resolve: ({ role }) => role,
    }),
    from: t.exposeInt('from'),
    to: t.exposeInt('to'),
  }),
});
const RouteStopType = builder.objectRef<RouteStop>('RouteStop').implement({
  description: 'A place where the route starts, stops or ends.',
  fields: (t) => ({
    role: t.field({ type: StopRoleType, resolve: ({ role }) => role }),
    slug: t.exposeString('slug', {
      nullable: true,
      description: 'The one of its city or its site. Nothing if it is only a name.',
    }),
    addedBy: t.exposeID('addedBy', {
      nullable: true,
      description: 'The change that adds its city, if it is not on the map yet.',
    }),
    isNamed: t.exposeBoolean('isNamed', {
      description: 'It is only a name with a point, and not a city or a site.',
    }),
    name: t.exposeString('name', { description: 'In Spanish.' }),
    longitude: t.exposeFloat('longitude', {
      nullable: true,
      description: 'Nothing if its city is no longer on the map.',
    }),
    latitude: t.exposeFloat('latitude', { nullable: true }),
    date: t.field({ type: EventDateType, nullable: true, resolve: ({ date }) => date }),
  }),
});
const OLD_RESOURCE = 'It is the first of its `goods`.';
const PARENT = 'The larger route that it is part of. A river has none.';
const ROUTE_WAR = 'The war that it was part of. Only in a military route.';
const CAUSES_TEXT = 'Why its people left. Only in a migration.';
const MigrationCauseType = builder.enumType('MigrationCause', {
  values: {
    CLIMATIC: { value: 'climatic' },
    ECONOMIC: { value: 'economic' },
    WAR: { value: 'war' },
    FORCED: { value: 'forced' },
  },
} as const);
const GOOD_DIRECTION =
  'From where the route starts to where it ends, or the other way. None if nobody has said it.';
const GOOD_LEG = 'The place of the only leg that it went along, from 1. Nothing for all of them.';
const RouteGoodType = builder.objectRef<RouteGood>('RouteGood').implement({
  description: 'Something that was taken along the route.',
  fields: (t) => ({
    name: t.exposeString('name', { description: 'In Spanish.' }),
    direction: t.field({
      type: LegDirection,
      description: GOOD_DIRECTION,
      resolve: ({ direction }) => direction,
    }),
    leg: t.exposeInt('leg', { nullable: true, description: GOOD_LEG }),
  }),
});
const RouteFigureType = builder.objectRef<RouteFigure>('RouteFigure').implement({
  description: 'How many went along the route, or how much, in those years.',
  fields: (t) => ({
    quantity: t.exposeFloat('quantity'),
    unit: t.exposeString('unit', { description: 'In Spanish, like «personas».' }),
    from: t.exposeInt('from'),
    to: t.exposeInt('to'),
    source: t.field({
      type: MovementSourceType,
      nullable: true,
      description: 'Nothing for the one of the route.',
      resolve: ({ source }) => source,
    }),
  }),
});
const SUBTYPE = 'One of the codes in `routeSubtypes`, of its class.';
const OTHER_KINDS = 'The other classes that it also belongs to. A river has none.';
const RouteType = builder.objectRef<Route>('Route').implement({
  description: `A route of one of the six classes, or a river. ${YEAR}`,
  fields: (t) => ({
    slug: t.exposeString('slug'),
    kind: t.field({ type: RouteKindType, resolve: ({ kind }) => kind }),
    subtype: t.exposeString('subtype', { nullable: true, description: SUBTYPE }),
    subtypeName: t.exposeString('subtypeName', { nullable: true, description: 'In Spanish.' }),
    otherKinds: t.field({
      type: [RouteKindType],
      description: OTHER_KINDS,
      resolve: ({ otherKinds }) => otherKinds,
    }),
    name: t.exposeString('name', { description: 'In Spanish.' }),
    englishName: t.exposeString('englishName', { nullable: true }),
    description: t.exposeString('description', { nullable: true, description: 'In Spanish.' }),
    resource: t.exposeString('resource', {
      nullable: true,
      description: 'The main thing that was taken along it, in Spanish.',
      deprecationReason: OLD_RESOURCE,
    }),
    from: t.exposeInt('from'),
    to: t.exposeInt('to'),
    legs: t.field({
      type: [RouteLegType],
      complexity: 100,
      resolve: ({ id }, _args, { database }) => legsOfRoute(database, id),
    }),
    states: t.field({
      type: [RouteStateType],
      complexity: 50,
      resolve: ({ id }, _args, { database }) => statesOfRoute(database, id),
    }),
    journey: t.exposeBoolean('journey', { description: JOURNEY }),
    calendar: t.field({
      type: CalendarType,
      description: ROUTE_CALENDAR,
      resolve: ({ calendar }) => calendar,
    }),
    stops: t.field({
      type: [RouteStopType],
      complexity: 50,
      description: 'In order.',
      resolve: ({ id }, _args, { database }) => stopsOfRoute(database, id),
    }),
    goods: t.field({
      type: [RouteGoodType],
      complexity: 50,
      description: 'In order.',
      resolve: ({ id }, _args, { database }) => goodsOfRoute(database, id),
    }),
    figures: t.field({
      type: [RouteFigureType],
      complexity: 50,
      description: 'In order.',
      resolve: ({ id }, _args, { database }) => figuresOfRoute(database, id),
    }),
    parentSlug: t.exposeString('parentSlug', { nullable: true, description: PARENT }),
    parentName: t.exposeString('parentName', { nullable: true, description: 'In Spanish.' }),
    ofWarSlug: t.exposeString('warSlug', { nullable: true, description: ROUTE_WAR }),
    ofWarName: t.exposeString('warName', { nullable: true, description: 'In Spanish.' }),
    causes: t.field({
      type: [MigrationCauseType],
      description: CAUSES_TEXT,
      resolve: ({ causes }) => causes,
    }),
  }),
});
builder.objectRef<RouteChange>('RouteChange').implement({
  description: 'The route was there in those years. It replaces all that the map has of it.',
  interfaces: [ChangeType],
  fields: (t) => ({
    routeKind: t.field({ type: RouteKindType, resolve: ({ routeKind }) => routeKind }),
    routeSubtype: t.exposeString('routeSubtype', { nullable: true, description: SUBTYPE }),
    routeSubtypeName: t.exposeString('routeSubtypeName', {
      nullable: true,
      description: 'In Spanish.',
    }),
    otherKinds: t.field({
      type: [RouteKindType],
      description: OTHER_KINDS,
      resolve: ({ otherKinds }) => otherKinds,
    }),
    routeName: t.exposeString('routeName', { description: 'In Spanish.' }),
    routeEnglishName: t.exposeString('routeEnglishName', { nullable: true }),
    routeDescription: t.exposeString('routeDescription', {
      nullable: true,
      description: 'In Spanish.',
    }),
    resource: t.exposeString('resource', {
      nullable: true,
      description: 'The main thing that was taken along it, in Spanish.',
      deprecationReason: OLD_RESOURCE,
    }),
    holds: t.exposeBoolean('routeHolds', {
      description: 'False to take the route from the map.',
    }),
    legs: t.field({
      type: [RouteLegType],
      complexity: 100,
      resolve: ({ id }, _args, { database }) => legsOfRouteChange(database, id),
    }),
    states: t.field({
      type: [RouteStateType],
      complexity: 50,
      resolve: ({ id }, _args, { database }) => statesOfRouteChange(database, id),
    }),
    journey: t.exposeBoolean('journey', { description: JOURNEY }),
    routeCalendar: t.field({
      type: CalendarType,
      description: ROUTE_CALENDAR,
      resolve: ({ routeCalendar }) => routeCalendar,
    }),
    stops: t.field({
      type: [RouteStopType],
      complexity: 50,
      description: 'In order.',
      resolve: ({ id }, _args, { database }) => stopsOfRouteChange(database, id),
    }),
    goods: t.field({
      type: [RouteGoodType],
      complexity: 50,
      description: 'In order.',
      resolve: ({ id }, _args, { database }) => goodsOfRouteChange(database, id),
    }),
    figures: t.field({
      type: [RouteFigureType],
      complexity: 50,
      description: 'In order.',
      resolve: ({ id }, _args, { database }) => figuresOfRouteChange(database, id),
    }),
    parentSlug: t.exposeString('parentSlug', { nullable: true, description: PARENT }),
    parentName: t.exposeString('parentName', { nullable: true, description: 'In Spanish.' }),
    ofWarSlug: t.exposeString('ofWarSlug', { nullable: true, description: ROUTE_WAR }),
    ofWarName: t.exposeString('ofWarName', { nullable: true, description: 'In Spanish.' }),
    causes: t.field({
      type: [MigrationCauseType],
      description: CAUSES_TEXT,
      resolve: ({ causes }) => causes,
    }),
  }),
});

const EventKindType = builder.enumType('EventKind', {
  values: {
    BATTLE: { value: 'battle' },
    SIEGE: { value: 'siege' },
    TREATY: { value: 'treaty' },
    OTHER: { value: 'other' },
  },
} as const);
const FORMS = 'How a battle was fought. Empty for the rest, and if nobody has said it.';
const BattleFormType = builder.enumType('BattleForm', {
  values: {
    LAND: { value: 'land' },
    NAVAL: { value: 'naval' },
    AIR: { value: 'air' },
    BOMBARDMENT: { value: 'bombardment' },
  },
} as const);
const EventRoleType = builder.enumType('EventRole', {
  values: {
    ATTACKER: { value: 'attacker' },
    DEFENDER: { value: 'defender' },
    SIGNATORY: { value: 'signatory' },
    MEDIATOR: { value: 'mediator' },
    OTHER: { value: 'other' },
  },
} as const);
const MONTH = 'From 1 to 12. Nothing if the source only gives the year.';
const EventPartyType = builder.objectRef<EventParty>('EventParty').implement({
  fields: (t) => ({
    role: t.field({ type: EventRoleType, resolve: ({ role }) => role }),
    name: t.exposeString('name', { description: 'In Spanish.' }),
    slug: t.exposeString('slug', {
      nullable: true,
      description: 'Its state or its region on the map. Nothing if it is not one.',
    }),
    leaders: t.exposeString('leaders', { nullable: true, description: 'Who led it, in Spanish.' }),
    won: t.exposeBoolean('won'),
  }),
});
const LAST_DATE = 'The same as the first one if it was over at once.';
const APPROXIMATE = 'It was around that date.';
const SOURCE_CALENDAR = 'The one of the source.';
const OF_SIEGE = 'The siege that a battle was part of, if it is on the map.';
const OF_WAR = 'The slug of the war that it was part of.';
const EVENT_PLACE = 'The slug of the city where it happened, if it is on the map.';
const EventType = builder.objectRef<HistoricalEvent>('Event').implement({
  description: 'What happened in a place on a date, such as a battle.',
  fields: (t) => ({
    slug: t.exposeString('slug'),
    kind: t.field({ type: EventKindType, resolve: ({ kind }) => kind }),
    forms: t.field({ type: [BattleFormType], description: FORMS, resolve: ({ forms }) => forms }),
    name: t.exposeString('name', { description: 'In Spanish.' }),
    englishName: t.exposeString('englishName', { nullable: true }),
    first: t.field({ type: EventDateType, resolve: ({ first }) => first }),
    last: t.field({
      type: EventDateType,
      description: LAST_DATE,
      resolve: ({ last }) => last,
    }),
    approximate: t.exposeBoolean('approximate', { description: APPROXIMATE }),
    calendar: t.field({
      type: CalendarType,
      description: SOURCE_CALENDAR,
      resolve: ({ calendar }) => calendar,
    }),
    longitude: t.exposeFloat('longitude'),
    latitude: t.exposeFloat('latitude'),
    citySlug: t.exposeString('placeSlug', { nullable: true, description: EVENT_PLACE }),
    cityName: t.exposeString('placeName', { nullable: true, description: 'In Spanish.' }),
    ofWarSlug: t.exposeString('warSlug', { nullable: true, description: OF_WAR }),
    ofWarName: t.exposeString('warName', { nullable: true, description: 'In Spanish.' }),
    ofSiegeSlug: t.exposeString('siegeSlug', { nullable: true, description: OF_SIEGE }),
    ofSiegeName: t.exposeString('siegeName', { nullable: true, description: 'In Spanish.' }),
    result: t.exposeString('result', { nullable: true, description: 'In Spanish.' }),
    participants: t.field({
      type: [EventPartyType],
      complexity: 50,
      resolve: ({ id }, _args, { database }) => partiesOfEvent(database, id),
    }),
  }),
});
builder.objectRef<EventChange>('EventChange').implement({
  description: 'It happened on that date. It replaces all that the map has of it.',
  interfaces: [ChangeType],
  fields: (t) => ({
    eventKind: t.field({ type: EventKindType, resolve: ({ eventKind }) => eventKind }),
    forms: t.field({ type: [BattleFormType], description: FORMS, resolve: ({ forms }) => forms }),
    eventName: t.exposeString('eventName', { description: 'In Spanish.' }),
    eventEnglishName: t.exposeString('eventEnglishName', { nullable: true }),
    first: t.field({ type: EventDateType, resolve: ({ first }) => first }),
    last: t.field({
      type: EventDateType,
      description: LAST_DATE,
      resolve: ({ last }) => last,
    }),
    approximate: t.exposeBoolean('approximate', { description: APPROXIMATE }),
    calendar: t.field({
      type: CalendarType,
      description: SOURCE_CALENDAR,
      resolve: ({ calendar }) => calendar,
    }),
    longitude: t.exposeFloat('longitude'),
    latitude: t.exposeFloat('latitude'),
    citySlug: t.exposeString('eventPlaceSlug', { nullable: true, description: EVENT_PLACE }),
    cityName: t.exposeString('eventPlaceName', { nullable: true, description: 'In Spanish.' }),
    ofWarSlug: t.exposeString('ofWarSlug', { nullable: true, description: OF_WAR }),
    ofWarName: t.exposeString('ofWarName', { nullable: true, description: 'In Spanish.' }),
    ofSiegeSlug: t.exposeString('ofSiegeSlug', { nullable: true, description: OF_SIEGE }),
    ofSiegeName: t.exposeString('ofSiegeName', { nullable: true, description: 'In Spanish.' }),
    result: t.exposeString('result', { nullable: true, description: 'In Spanish.' }),
    holds: t.exposeBoolean('eventHolds', {
      description: 'False to take the event from the map.',
    }),
    participants: t.field({
      type: [EventPartyType],
      complexity: 50,
      resolve: ({ id }, _args, { database }) => partiesOfEventChange(database, id),
    }),
  }),
});

const WarKindType = builder.enumType('WarKind', {
  values: {
    WAR: { value: 'war' },
    CIVIL_WAR: { value: 'civil_war' },
    REVOLT: { value: 'revolt' },
    OTHER: { value: 'other' },
  },
} as const);
const JOINED = 'In the calendar of the war. Nothing if it was in it from the start.';
const WITHDREW = 'In the calendar of the war. Nothing if it was in it until the end.';
const WarMemberType = builder.objectRef<WarMember>('WarMember').implement({
  fields: (t) => ({
    name: t.exposeString('name', { description: 'In Spanish.' }),
    slug: t.exposeString('slug', {
      nullable: true,
      description: 'Its state or its region on the map. Nothing if it is not one.',
    }),
    joined: t.field({
      type: EventDateType,
      nullable: true,
      description: JOINED,
      resolve: ({ joined }) => joined,
    }),
    withdrew: t.field({
      type: EventDateType,
      nullable: true,
      description: WITHDREW,
      resolve: ({ withdrew }) => withdrew,
    }),
  }),
});
const WarSideType = builder.objectRef<WarSide>('WarSide').implement({
  fields: (t) => ({
    id: t.exposeID('id', { description: 'The same one after someone edits the war.' }),
    name: t.exposeString('name', { description: 'In Spanish.' }),
    won: t.exposeBoolean('won'),
    members: t.field({ type: [WarMemberType], resolve: ({ members }) => members }),
  }),
});
const LARGER_WAR = 'The slug of the larger war that it is part of.';
const WarType = builder.objectRef<War>('War').implement({
  description: 'A conflict that lasts for a time. It can be part of a larger one.',
  fields: (t) => ({
    slug: t.exposeString('slug'),
    kind: t.field({ type: WarKindType, resolve: ({ kind }) => kind }),
    name: t.exposeString('name', { description: 'In Spanish.' }),
    englishName: t.exposeString('englishName', { nullable: true }),
    first: t.field({ type: EventDateType, resolve: ({ first }) => first }),
    last: t.field({ type: EventDateType, description: LAST_DATE, resolve: ({ last }) => last }),
    approximate: t.exposeBoolean('approximate', { description: APPROXIMATE }),
    calendar: t.field({
      type: CalendarType,
      description: SOURCE_CALENDAR,
      resolve: ({ calendar }) => calendar,
    }),
    parentSlug: t.exposeString('parentSlug', { nullable: true, description: LARGER_WAR }),
    parentName: t.exposeString('parentName', { nullable: true, description: 'In Spanish.' }),
    result: t.exposeString('result', { nullable: true, description: 'In Spanish.' }),
    sides: t.field({
      type: [WarSideType],
      complexity: 100,
      resolve: ({ id }, _args, { database }) => sidesOf(database, 'war', id),
    }),
  }),
});
builder.objectRef<WarChange>('WarChange').implement({
  description: 'There was a war in those dates. It replaces all that the map has of it.',
  interfaces: [ChangeType],
  fields: (t) => ({
    warKind: t.field({ type: WarKindType, resolve: ({ warKind }) => warKind }),
    warName: t.exposeString('warName', { description: 'In Spanish.' }),
    warEnglishName: t.exposeString('warEnglishName', { nullable: true }),
    first: t.field({ type: EventDateType, resolve: ({ first }) => first }),
    last: t.field({ type: EventDateType, description: LAST_DATE, resolve: ({ last }) => last }),
    approximate: t.exposeBoolean('approximate', { description: APPROXIMATE }),
    calendar: t.field({
      type: CalendarType,
      description: SOURCE_CALENDAR,
      resolve: ({ calendar }) => calendar,
    }),
    parentSlug: t.exposeString('parentSlug', { nullable: true, description: LARGER_WAR }),
    parentName: t.exposeString('parentName', { nullable: true, description: 'In Spanish.' }),
    result: t.exposeString('result', { nullable: true, description: 'In Spanish.' }),
    holds: t.exposeBoolean('warHolds', { description: 'False to take the war from the map.' }),
    sides: t.field({
      type: [WarSideType],
      complexity: 100,
      resolve: ({ id }, _args, { database }) => sidesOf(database, 'change_war', id),
    }),
  }),
});

const OF_CAMPAIGN_SIDE = 'One of the sides of its war. Nothing without a war.';
const ARMY = 'Whose army it was, in Spanish: the name of its side, if it has a war.';
const MOVEMENT_SOURCE = 'Nothing if it is the one of the campaign.';
const CampaignMovementType = builder.objectRef<CampaignMovement>('CampaignMovement').implement({
  description: 'From one place to the next one.',
  fields: (t) => ({
    name: t.exposeString('name', { nullable: true, description: 'In Spanish.' }),
    line: t.field({
      type: LineStringType,
      description: 'In the direction of the army.',
      resolve: ({ line }) => line,
    }),
    medium: t.field({ type: LegMedium, resolve: ({ medium }) => medium }),
    departed: t.field({ type: EventDateType, resolve: ({ departed }) => departed }),
    arrived: t.field({ type: EventDateType, resolve: ({ arrived }) => arrived }),
    source: t.field({
      type: MovementSourceType,
      nullable: true,
      description: MOVEMENT_SOURCE,
      resolve: ({ source }) => source,
    }),
  }),
});
const CampaignEventType = builder.objectRef<CampaignEvent>('CampaignEvent').implement({
  description: 'A battle, a siege or another event that was part of a campaign.',
  fields: (t) => ({
    slug: t.exposeString('slug'),
    name: t.exposeString('name', { description: 'In Spanish.' }),
    first: t.field({ type: EventDateType, resolve: ({ first }) => first }),
  }),
});
const CampaignType = builder.objectRef<Campaign>('Campaign').implement({
  description: 'The way of an army of one side of a war, movement by movement.',
  fields: (t) => ({
    slug: t.exposeString('slug'),
    name: t.exposeString('name', { description: 'In Spanish.' }),
    englishName: t.exposeString('englishName', { nullable: true }),
    first: t.field({ type: EventDateType, resolve: ({ first }) => first }),
    last: t.field({ type: EventDateType, description: LAST_DATE, resolve: ({ last }) => last }),
    approximate: t.exposeBoolean('approximate', { description: APPROXIMATE }),
    calendar: t.field({
      type: CalendarType,
      description: SOURCE_CALENDAR,
      resolve: ({ calendar }) => calendar,
    }),
    ofWarSlug: t.exposeString('warSlug', { nullable: true, description: OF_WAR }),
    ofWarName: t.exposeString('warName', { nullable: true, description: 'In Spanish.' }),
    sideId: t.exposeID('sideId', { nullable: true, description: OF_CAMPAIGN_SIDE }),
    sideName: t.exposeString('sideName', { description: ARMY }),
    leaders: t.exposeString('leaders', { nullable: true }),
    result: t.exposeString('result', { nullable: true, description: 'In Spanish.' }),
    movements: t.field({
      type: [CampaignMovementType],
      complexity: 100,
      resolve: ({ id }, _args, { database }) => movementsOf(database, 'campaign', id),
    }),
    events: t.field({
      type: [CampaignEventType],
      complexity: 50,
      resolve: ({ id }, _args, { database }) => eventsOfCampaign(database, 'campaign', id),
    }),
  }),
});
builder.objectRef<CampaignChange>('CampaignChange').implement({
  description: 'An army made that way on those dates. It replaces all that the map has of it.',
  interfaces: [ChangeType],
  fields: (t) => ({
    campaignName: t.exposeString('campaignName', { description: 'In Spanish.' }),
    campaignEnglishName: t.exposeString('campaignEnglishName', { nullable: true }),
    first: t.field({ type: EventDateType, resolve: ({ first }) => first }),
    last: t.field({ type: EventDateType, description: LAST_DATE, resolve: ({ last }) => last }),
    approximate: t.exposeBoolean('approximate', { description: APPROXIMATE }),
    calendar: t.field({
      type: CalendarType,
      description: SOURCE_CALENDAR,
      resolve: ({ calendar }) => calendar,
    }),
    ofWarSlug: t.exposeString('ofWarSlug', { nullable: true, description: OF_WAR }),
    ofWarName: t.exposeString('ofWarName', { nullable: true, description: 'In Spanish.' }),
    sideId: t.exposeID('sideId', { nullable: true, description: OF_CAMPAIGN_SIDE }),
    sideName: t.exposeString('sideName', { description: ARMY }),
    leaders: t.exposeString('leaders', { nullable: true }),
    result: t.exposeString('result', { nullable: true, description: 'In Spanish.' }),
    holds: t.exposeBoolean('campaignHolds', {
      description: 'False to take the campaign from the map.',
    }),
    movements: t.field({
      type: [CampaignMovementType],
      complexity: 100,
      resolve: ({ id }, _args, { database }) => movementsOf(database, 'change_campaign', id),
    }),
    events: t.field({
      type: [CampaignEventType],
      complexity: 50,
      resolve: ({ id }, _args, { database }) => eventsOfCampaign(database, 'change_campaign', id),
    }),
  }),
});

const DisputeRole = builder.enumType('DisputeRole', {
  values: { CONTROLS: { value: 'controls' }, CLAIMS: { value: 'claims' } },
} as const);
const DisputePartyType = builder.objectRef<DisputeParty>('DisputeParty').implement({
  description: `Who held the land or claimed it, in some of its years. ${YEAR}`,
  fields: (t) => ({
    role: t.field({ type: DisputeRole, resolve: ({ role }) => role }),
    name: t.exposeString('name', { description: 'In Spanish.' }),
    slug: t.exposeString('slug', {
      nullable: true,
      description: 'Its state on the map. Nothing if it is not one.',
    }),
    from: t.exposeInt('from'),
    to: t.exposeInt('to'),
  }),
});
const DisputeType = builder.objectRef<Dispute>('Dispute').implement({
  description: `Land that several parties claim. ${YEAR}`,
  fields: (t) => ({
    slug: t.exposeString('slug'),
    name: t.exposeString('name', { description: 'In Spanish.' }),
    englishName: t.exposeString('englishName'),
    from: t.exposeInt('from'),
    to: t.exposeInt('to'),
    borders: t.field({
      type: MultiPolygonType,
      complexity: 100,
      resolve: ({ id }, _args, { database }) => bordersOfDispute(database, id),
    }),
    parties: t.field({
      type: [DisputePartyType],
      complexity: 50,
      resolve: ({ id }, _args, { database }) => partiesOfDispute(database, id),
    }),
  }),
});
builder.objectRef<DisputeChange>('DisputeChange').implement({
  description: 'The land was in dispute in those years. It replaces all that the map has of it.',
  interfaces: [ChangeType],
  fields: (t) => ({
    disputeName: t.exposeString('disputeName', { description: 'In Spanish.' }),
    disputeEnglishName: t.exposeString('disputeEnglishName'),
    holds: t.exposeBoolean('disputeHolds', {
      description: 'False to take the dispute from the map.',
    }),
    borders: t.field({
      type: MultiPolygonType,
      complexity: 100,
      resolve: ({ id }, _args, { database }) => bordersOfDisputeChange(database, id),
    }),
    parties: t.field({
      type: [DisputePartyType],
      complexity: 50,
      resolve: ({ id }, _args, { database }) => partiesOfDisputeChange(database, id),
    }),
  }),
});

builder.objectRef<StagesChange>('StagesChange').implement({
  description: 'All the stages of a state. Its years go from the first one to the last.',
  interfaces: [ChangeType],
  fields: (t) => ({
    stages: t.field({
      type: [StageType],
      complexity: 50,
      resolve: ({ id }, _args, { database }) => stagesOfChange(database, id),
    }),
  }),
});

const RelationKinds = builder.objectRef<RelationKind>('RelationKinds').implement({
  description: 'What a relation can go from and to.',
  fields: (t) => ({
    type: t.field({
      type: RelationType,
      deprecationReason: OLD_TYPE,
      resolve: ({ code }) => knownType(code),
    }),
    code: t.exposeString('code'),
    name: t.exposeString('name', { description: 'In Spanish: "Vasallo de".' }),
    inverse: t.exposeString('inverse', {
      description: 'The same from the other side: "Sus vasallos".',
    }),
    custom: t.exposeBoolean('custom', { description: 'Whether a member added it.' }),
    subject: t.field({
      type: EntityKind,
      resolve: ({ subject_kind }) => subject_kind as Entity['kind'],
    }),
    regions: t.exposeBoolean('regions', {
      description: 'Whether it can also go from a region, instead of from `subject`.',
    }),
    sites: t.exposeBoolean('sites', {
      description: 'Whether it can also go from a site, instead of from `subject`.',
    }),
    object: t.field({
      type: EntityKind,
      resolve: ({ object_kind }) => object_kind as Entity['kind'],
    }),
  }),
});

const DESCRIPTION = `What its card says, in Spanish. Up to ${MAX_DESCRIPTION} characters.`;
const NewState = builder.inputType('NewState', {
  fields: (t) => ({
    isRegion: t.boolean({ description: 'A region, and not a state.' }),
    isCulture: t.boolean({ description: 'An archaeological culture. Only a state can be one.' }),
    description: t.string({ description: DESCRIPTION }),
    name: t.string({ required: true, description: 'In Spanish.' }),
    englishName: t.string({ required: true }),
    wikidataId: t.string(),
  }),
});
const NewCity = builder.inputType('NewCity', {
  fields: (t) => ({
    isSite: t.boolean({ description: 'A site, and not a city.' }),
    description: t.string({ description: DESCRIPTION }),
    name: t.string({ required: true, description: 'In Spanish.' }),
    englishName: t.string({ required: true }),
    wikidataId: t.string(),
  }),
});
const SourceInput = builder.inputType('SourceInput', {
  fields: (t) => ({
    title: t.string({ required: true }),
    url: t.string({ description: 'Nothing for a book that is not on the web.' }),
    locator: t.string({ required: true, description: 'The place inside it, such as a page.' }),
  }),
});
const StateChangeInput = builder.inputType('StateChangeInput', {
  description: `Of a state or of a region. It has either \`slug\` or \`newState\`. ${YEAR}`,
  fields: (t) => ({
    slug: t.string(),
    newState: t.field({ type: NewState }),
    from: t.int({ required: true }),
    to: t.int({ required: true }),
    borderPrecision: t.field({ type: BorderPrecision, required: true }),
    borders: t.field({ type: MultiPolygonType, required: true }),
    source: t.field({ type: SourceInput, required: true }),
    note: t.string(),
  }),
});
const CityChangeInput = builder.inputType('CityChangeInput', {
  description: `Of a city or of a site. It has either \`slug\` or \`newCity\`. ${YEAR}`,
  fields: (t) => ({
    slug: t.string(),
    newCity: t.field({ type: NewCity }),
    from: t.int({ required: true }),
    to: t.int({ required: true }),
    longitude: t.float({ required: true }),
    latitude: t.float({ required: true }),
    since: t.field({ type: CitySince, required: true }),
    source: t.field({ type: SourceInput, required: true }),
    note: t.string(),
  }),
});
const RelationChangeInput = builder.inputType('RelationChangeInput', {
  description: `Both entities are on the map. ${YEAR}`,
  fields: (t) => ({
    subject: t.string({ required: true, description: 'The slug of the one it goes from.' }),
    type: t.field({ type: RelationType, deprecationReason: OLD_TYPE }),
    typeCode: t.string({ description: TYPE_CODE }),
    object: t.string({ required: true, description: 'The slug of the one it goes to.' }),
    holds: t.boolean({
      required: true,
      description: 'False to take from the map a relation that did not exist.',
    }),
    from: t.int({ required: true }),
    to: t.int({ required: true }),
    source: t.field({ type: SourceInput, required: true }),
    note: t.string(),
  }),
});

const NameChangeInput = builder.inputType('NameChangeInput', {
  description: `It needs at least one of the two names. ${YEAR}`,
  fields: (t) => ({
    slug: t.string({ required: true, description: 'It does not change with the name.' }),
    name: t.string({ description: 'In Spanish.' }),
    englishName: t.string(),
    isGeneral: t.boolean({ description: `${GENERAL} Then its years do not count.` }),
    from: t.int({ required: true }),
    to: t.int({ required: true }),
    source: t.field({ type: SourceInput, required: true }),
    note: t.string(),
  }),
});
const KindChangeInput = builder.inputType('KindChangeInput', {
  fields: (t) => ({
    slug: t.string({ required: true }),
    isRegion: t.boolean({ required: true, description: 'If not, it is a state.' }),
    isCulture: t.boolean({
      description:
        'An archaeological culture. Only a state can be one, and without this it stays as it was.',
    }),
    note: t.string(),
  }),
});
const DescriptionChangeInput = builder.inputType('DescriptionChangeInput', {
  fields: (t) => ({
    slug: t.string({
      required: true,
      description: 'Of a state, a region, a city or a site.',
    }),
    description: t.string({ description: `${DESCRIPTION} Nothing to take away the one it has.` }),
    source: t.field({ type: SourceInput, required: true }),
    note: t.string(),
  }),
});
const ColourChangeInput = builder.inputType('ColourChangeInput', {
  fields: (t) => ({
    slug: t.string({ required: true }),
    hue: t.int({ required: true, description: 'From 0 to 11.' }),
    shade: t.int({ required: true, description: 'From 0 to 2.' }),
    note: t.string(),
  }),
});

const PlaceNameChangeInput = builder.inputType('PlaceNameChangeInput', {
  description: `All that the map will have of the name. ${YEAR}`,
  fields: (t) => ({
    slug: t.string({ description: 'Nothing for a new one.' }),
    kind: t.field({ type: PlaceNameKind, required: true }),
    name: t.string({ required: true, description: 'In Spanish.' }),
    englishName: t.string(),
    holds: t.boolean({ required: true, description: 'False to take it from the map.' }),
    from: t.int({ required: true }),
    to: t.int({ required: true }),
    longitude: t.float({ required: true }),
    latitude: t.float({ required: true }),
    usedBy: t.string({ required: true, description: USED_BY }),
    refersTo: t.string({ description: REFERS_TO }),
    source: t.field({ type: SourceInput, required: true }),
    note: t.string(),
  }),
});

const ResourceChangeInput = builder.inputType('ResourceChangeInput', {
  description: `All that the cards will have of the resource. ${YEAR}`,
  fields: (t) => ({
    slug: t.string({ description: 'Nothing for a new one.' }),
    kind: t.field({ type: ResourceKindType, required: true }),
    title: t.string({ required: true, description: 'As it was published, in its language.' }),
    url: t.string({
      description: 'Only a monograph, or an article with a DOI, can be without it.',
    }),
    authors: t.string(),
    year: t.int({ description: 'When it was published.' }),
    language: t.string({ description: LANGUAGE }),
    publisher: t.string({ description: PUBLISHER }),
    minutes: t.int({ description: 'Only of a video.' }),
    doi: t.string({ description: 'Only of an article.' }),
    isbn: t.string({ description: 'Only of a monograph.' }),
    licence: t.string({ description: 'Only of a reconstruction.' }),
    position: t.int({ description: POSITION }),
    from: t.int({
      description: 'The first year that it is about. Nothing for all the ones of its cards.',
    }),
    to: t.int({ description: 'With the first one, or neither.' }),
    entities: t.stringList({
      required: true,
      description: 'The slugs of the states, regions, cities and sites whose cards have it.',
    }),
    holds: t.boolean({ required: true, description: 'False to take it from the cards.' }),
    note: t.string(),
  }),
});

const EventDateInput = builder.inputType('EventDateInput', {
  description: `As exact as its source. ${YEAR}`,
  fields: (t) => ({
    year: t.int({ required: true }),
    month: t.int({ description: MONTH }),
    day: t.int({ description: 'Only with a month.' }),
  }),
});
const RouteLegInput = builder.inputType('RouteLegInput', {
  fields: (t) => ({
    line: t.field({ type: LineStringType, required: true }),
    from: t.int({ description: 'Nothing for the first year of the route.' }),
    to: t.int({ description: 'Nothing for the last one.' }),
    medium: t.field({ type: LegMedium, description: 'By land without it, and a river by itself.' }),
    certainty: t.field({ type: LegCertainty, description: 'Approximate without it.' }),
    direction: t.field({
      type: LegDirection,
      description: 'Without it, forward in a journey and none in the rest.',
    }),
    importance: t.int({ description: `${IMPORTANCE} 2 without it.` }),
    branch: t.string({ description: BRANCH }),
    stage: t.string({ description: STAGE }),
    departed: t.field({
      type: EventDateInput,
      description: 'Required in a journey, where it goes instead of the years.',
    }),
    arrived: t.field({ type: EventDateInput, description: 'Nothing if it was the same date.' }),
    source: t.field({ type: SourceInput, description: LEG_SOURCE }),
  }),
});
const RouteStateInput = builder.inputType('RouteStateInput', {
  fields: (t) => ({
    slug: t.string({ description: 'The one of a state. Without it, a name.' }),
    name: t.string({
      description: 'In Spanish: a person or a people that is not a state on the map.',
    }),
    role: t.field({ type: ParticipantRoleType }),
    from: t.int({ description: 'Nothing for the first year of the route.' }),
    to: t.int({ description: 'Nothing for the last one.' }),
  }),
});
const RouteStopInput = builder.inputType('RouteStopInput', {
  description: 'A city or a site of the map, or a name with its point.',
  fields: (t) => ({
    role: t.field({ type: StopRoleType, required: true }),
    slug: t.string({ description: 'The one of a city or a site. Without it, a name.' }),
    name: t.string({ description: 'In Spanish.' }),
    longitude: t.float(),
    latitude: t.float(),
    date: t.field({ type: EventDateInput }),
  }),
});
const RouteGoodInput = builder.inputType('RouteGoodInput', {
  fields: (t) => ({
    name: t.string({ required: true, description: 'In Spanish.' }),
    direction: t.field({ type: LegDirection, description: GOOD_DIRECTION }),
    leg: t.int({ description: GOOD_LEG }),
  }),
});
const RouteFigureInput = builder.inputType('RouteFigureInput', {
  fields: (t) => ({
    quantity: t.float({ required: true, description: 'More than 0.' }),
    unit: t.string({ required: true, description: 'In Spanish, like «personas».' }),
    from: t.int({ description: 'Nothing for the first year of the route.' }),
    to: t.int({ description: 'Nothing for the last one.' }),
    source: t.field({ type: SourceInput, description: 'Nothing for the one of the route.' }),
  }),
});
const RouteChangeInput = builder.inputType('RouteChangeInput', {
  description: `All that the map will have of the route. ${YEAR}`,
  fields: (t) => ({
    slug: t.string({ description: 'Nothing for a new one.' }),
    kind: t.field({ type: RouteKindType, required: true }),
    subtype: t.string({ description: `${SUBTYPE} Its name also works.` }),
    otherKinds: t.field({ type: [RouteKindType], description: OTHER_KINDS }),
    name: t.string({ required: true, description: 'In Spanish.' }),
    englishName: t.string(),
    description: t.string({ description: 'In Spanish.' }),
    resource: t.string({
      description: 'The main thing that was taken along it, in Spanish.',
      deprecationReason: OLD_RESOURCE,
    }),
    holds: t.boolean({ required: true, description: 'False to take it from the map.' }),
    from: t.int({ required: true }),
    to: t.int({ required: true }),
    legs: t.field({ type: [RouteLegInput], required: true }),
    states: t.field({
      type: [RouteStateInput],
      required: true,
      description: 'Who took part in it. Only a river can have none.',
    }),
    journey: t.boolean({ description: `${JOURNEY} A river cannot.` }),
    calendar: t.field({
      type: CalendarType,
      description: `${ROUTE_CALENDAR} Gregorian without it.`,
    }),
    stops: t.field({ type: [RouteStopInput], description: 'In order.' }),
    goods: t.field({ type: [RouteGoodInput], description: 'In order.' }),
    figures: t.field({ type: [RouteFigureInput], description: 'In order.' }),
    parent: t.string({ description: `${PARENT} Its slug.` }),
    war: t.string({ description: `${ROUTE_WAR} Its slug.` }),
    causes: t.field({ type: [MigrationCauseType], description: CAUSES_TEXT }),
    gathers: t.boolean({
      description: 'It only puts other routes together, so it has no legs of its own.',
    }),
    source: t.field({ type: SourceInput, required: true }),
    note: t.string(),
  }),
});

const EventPartyInput = builder.inputType('EventPartyInput', {
  fields: (t) => ({
    role: t.field({ type: EventRoleType, required: true }),
    name: t.string({ required: true, description: 'In Spanish.' }),
    slug: t.string({ description: 'Its state or its region on the map, if it is one.' }),
    leaders: t.string({ description: 'Who led it, in Spanish.' }),
    won: t.boolean({ required: true }),
  }),
});
const EventChangeInput = builder.inputType('EventChangeInput', {
  description: 'All that the map will have of the event.',
  fields: (t) => ({
    slug: t.string({ description: 'Nothing for a new one.' }),
    kind: t.field({ type: EventKindType, required: true }),
    forms: t.field({ type: [BattleFormType], description: 'Only for a battle.' }),
    name: t.string({ required: true, description: 'In Spanish.' }),
    englishName: t.string(),
    holds: t.boolean({ required: true, description: 'False to take it from the map.' }),
    first: t.field({ type: EventDateInput, required: true }),
    last: t.field({ type: EventDateInput, description: 'Nothing if it was over at once.' }),
    approximate: t.boolean({ required: true, description: APPROXIMATE }),
    calendar: t.field({ type: CalendarType, required: true, description: SOURCE_CALENDAR }),
    longitude: t.float({ required: true }),
    latitude: t.float({ required: true }),
    city: t.string({ description: EVENT_PLACE }),
    siege: t.string({ description: 'The siege that a battle was part of.' }),
    war: t.string({ description: OF_WAR }),
    result: t.string({ description: 'In Spanish.' }),
    participants: t.field({ type: [EventPartyInput], required: true }),
    source: t.field({ type: SourceInput, required: true }),
    note: t.string(),
  }),
});

const WarMemberInput = builder.inputType('WarMemberInput', {
  fields: (t) => ({
    name: t.string({ required: true, description: 'In Spanish.' }),
    slug: t.string({ description: 'Its state or its region on the map, if it is one.' }),
    joined: t.field({ type: EventDateInput, description: JOINED }),
    withdrew: t.field({ type: EventDateInput, description: WITHDREW }),
  }),
});
const WarSideInput = builder.inputType('WarSideInput', {
  fields: (t) => ({
    id: t.id({ description: 'Nothing for a new one. Its campaigns know it by this.' }),
    name: t.string({ required: true, description: 'In Spanish.' }),
    won: t.boolean({ required: true }),
    members: t.field({ type: [WarMemberInput], required: true, description: 'At least one.' }),
  }),
});
const CampaignMovementInput = builder.inputType('CampaignMovementInput', {
  fields: (t) => ({
    name: t.string({ description: 'In Spanish.' }),
    line: t.field({
      type: LineStringType,
      required: true,
      description: 'In the direction of the army.',
    }),
    medium: t.field({ type: LegMedium, description: 'By land without it.' }),
    departed: t.field({ type: EventDateInput, required: true }),
    arrived: t.field({ type: EventDateInput, description: 'Nothing if it was the same date.' }),
    source: t.field({ type: SourceInput, description: MOVEMENT_SOURCE }),
  }),
});
const CampaignChangeInput = builder.inputType('CampaignChangeInput', {
  description: 'All that the map will have of the campaign.',
  fields: (t) => ({
    slug: t.string({ description: 'Nothing for a new one.' }),
    name: t.string({ required: true, description: 'In Spanish.' }),
    englishName: t.string(),
    first: t.field({ type: EventDateInput, required: true }),
    last: t.field({ type: EventDateInput, description: 'Nothing if it is the same date.' }),
    approximate: t.boolean({ required: true, description: APPROXIMATE }),
    calendar: t.field({ type: CalendarType, required: true, description: SOURCE_CALENDAR }),
    war: t.string({ description: OF_WAR }),
    side: t.id({ description: 'The id of one of the sides of its war. Required with a war.' }),
    army: t.string({ description: 'Whose army it was, in Spanish. Required without a war.' }),
    leaders: t.string(),
    result: t.string({ description: 'In Spanish.' }),
    holds: t.boolean({ required: true, description: 'False to take it from the map.' }),
    movements: t.field({
      type: [CampaignMovementInput],
      required: true,
      description: 'In order: each one leaves after the one before has arrived.',
    }),
    events: t.stringList({ required: true, description: 'The slugs of its battles and sieges.' }),
    source: t.field({ type: SourceInput, required: true }),
    note: t.string(),
  }),
});
const WarChangeInput = builder.inputType('WarChangeInput', {
  description: 'All that the map will have of the war.',
  fields: (t) => ({
    slug: t.string({ description: 'Nothing for a new one.' }),
    kind: t.field({ type: WarKindType, required: true }),
    name: t.string({ required: true, description: 'In Spanish.' }),
    englishName: t.string(),
    holds: t.boolean({ required: true, description: 'False to take it from the map.' }),
    first: t.field({ type: EventDateInput, required: true }),
    last: t.field({ type: EventDateInput, description: 'Nothing if it was over at once.' }),
    approximate: t.boolean({ required: true, description: APPROXIMATE }),
    calendar: t.field({ type: CalendarType, required: true, description: SOURCE_CALENDAR }),
    parent: t.string({ description: LARGER_WAR }),
    result: t.string({ description: 'In Spanish.' }),
    sides: t.field({
      type: [WarSideInput],
      required: true,
      description: 'At least two. The same member can be in several, in different dates.',
    }),
    source: t.field({ type: SourceInput, required: true }),
    note: t.string(),
  }),
});

const DisputePartyInput = builder.inputType('DisputePartyInput', {
  fields: (t) => ({
    role: t.field({ type: DisputeRole, required: true }),
    name: t.string({ required: true, description: 'In Spanish.' }),
    slug: t.string({ description: 'Its state on the map, if it is one.' }),
    from: t.int({ description: 'Nothing for the first year of the dispute.' }),
    to: t.int({ description: 'Nothing for the last one.' }),
  }),
});
const DisputeChangeInput = builder.inputType('DisputeChangeInput', {
  description: `All that the map will have of the dispute. ${YEAR}`,
  fields: (t) => ({
    slug: t.string({ description: 'Nothing for a new one.' }),
    name: t.string({ required: true, description: 'In Spanish.' }),
    englishName: t.string({ required: true }),
    holds: t.boolean({ required: true, description: 'False to take it from the map.' }),
    from: t.int({ required: true }),
    to: t.int({ required: true }),
    borders: t.field({ type: MultiPolygonType, required: true }),
    parties: t.field({ type: [DisputePartyInput], required: true }),
    source: t.field({ type: SourceInput, required: true }),
    note: t.string(),
  }),
});

const StageInput = builder.inputType('StageInput', {
  fields: (t) => ({
    name: t.string({ required: true, description: 'In Spanish.' }),
    englishName: t.string({ required: true }),
    description: t.string({
      description: `What happened in it, in Spanish. Up to ${MAX_DESCRIPTION} characters.`,
    }),
    from: t.int({ required: true }),
    to: t.int({ required: true }),
    parent: t.int({
      description: 'The position in the list, from 0, of the one that it is inside of.',
    }),
  }),
});
const StagesChangeInput = builder.inputType('StagesChangeInput', {
  description: `All the stages that the state will have. ${YEAR}`,
  fields: (t) => ({
    slug: t.string({ required: true }),
    stages: t.field({ type: [StageInput], required: true }),
    source: t.field({
      type: SourceInput,
      required: true,
      description: 'Of what is new. The stages that do not change keep theirs.',
    }),
    note: t.string(),
  }),
});

const MergeChangeInput = builder.inputType('MergeChangeInput', {
  fields: (t) => ({
    slug: t.string({ required: true, description: 'The one that leaves the map.' }),
    into: t.string({ required: true, description: 'The slug of the one that takes its years.' }),
    source: t.field({ type: SourceInput, required: true }),
    note: t.string(),
  }),
});
const StateMergeInput = builder.inputType('StateMergeInput', {
  fields: (t) => ({
    state: t.string({ required: true, description: 'The slug of the one that stays.' }),
    others: t.stringList({ required: true, description: 'The slugs of the ones that it takes.' }),
    source: t.field({ type: SourceInput, required: true }),
    note: t.string(),
  }),
});
const RegionTransferInput = builder.inputType('RegionTransferInput', {
  fields: (t) => ({
    region: t.string({ required: true, description: 'Its slug.' }),
    state: t.string({ required: true, description: 'The slug of the one that gets it.' }),
    typeCode: t.string({
      required: true,
      description: 'part_of, vassal_of, nominal_vassal_of or region_held_by.',
    }),
    from: t.int({ required: true }),
    to: t.int({ required: true }),
    source: t.field({ type: SourceInput, required: true }),
    note: t.string(),
  }),
});

const BatchStatus = builder.enumType('BatchStatus', {
  values: {
    WAITING: { value: 'waiting', description: 'It is being read.' },
    DONE: { value: 'done', description: 'All its changes are saved.' },
    FAILED: { value: 'failed', description: 'It has errors, so nothing is saved.' },
  },
} as const);
const BatchStep = builder.enumType('BatchStep', {
  description: 'What can be done at once with all the changes of a file or a transfer.',
  values: {
    SUBMIT: { value: 'submit', description: 'Sends the drafts to review.' },
    PUBLISH: { value: 'publish', description: 'The ones in review.' },
    REJECT: { value: 'reject', description: 'The ones in review. It needs a note.' },
    UNDO: { value: 'undo', description: 'Takes the published ones off the map.' },
  },
} as const);
const RowProblem = builder.enumType('RowProblem', {
  values: {
    NOT_READABLE: { value: 'not_readable', description: 'It is not a CSV or a GeoJSON.' },
    EMPTY: { value: 'empty' },
    TOO_MANY: { value: 'too_many', description: 'The file has too many rows.' },
    UNKNOWN_COLUMN: { value: 'unknown_column' },
    MISSING: { value: 'missing' },
    NOT_A_YEAR: { value: 'not_a_year' },
    YEARS_ORDER: { value: 'years_order', description: 'The last year is before the first.' },
    NOT_A_NUMBER: { value: 'not_a_number' },
    NOT_AN_OPTION: { value: 'not_an_option' },
    SLUG_OR_NAME: { value: 'slug_or_name', description: 'It has both, or neither.' },
    ONLY_NEW: { value: 'only_new', description: 'It only goes with what is new.' },
    WRONG_SHAPE: { value: 'wrong_shape' },
    NOT_ON_MAP: { value: 'not_on_map' },
    INVALID: { value: 'invalid', description: 'Anything else. The message says what.' },
  },
} as const);
const RowErrorType = builder.objectRef<RowError>('RowError').implement({
  fields: (t) => ({
    row: t.exposeInt('row', {
      nullable: true,
      description:
        'As a spreadsheet counts them, or the number of the feature, from 1. Nothing for the whole file.',
    }),
    column: t.exposeString('column', { nullable: true }),
    problem: t.field({ type: RowProblem, resolve: ({ problem }) => problem }),
    message: t.exposeString('message'),
  }),
});
const BatchKind = builder.enumType('BatchKind', {
  description: 'What its changes have in common.',
  values: {
    FILE: { value: 'file', description: 'Someone sent them in a file.' },
    TRANSFER: { value: 'transfer', description: 'A region goes to another state.' },
    MERGE: { value: 'merge', description: 'Several states become one.' },
  },
} as const);
const BatchType = builder.objectRef<Batch>('ChangeBatch').implement({
  description: 'Many changes that go together. Either all of them are saved or none is.',
  fields: (t) => ({
    id: t.exposeID('id'),
    name: t.exposeString('name'),
    author: t.exposeString('authorName'),
    apiKey: t.exposeString('apiKeyName', { nullable: true }),
    kind: t.field({ type: BatchKind, resolve: ({ kind }) => kind }),
    isTransfer: t.boolean({
      deprecationReason: 'Use `kind`, which also tells a merge.',
      resolve: ({ kind }) => kind === 'transfer',
    }),
    createdAt: t.string({ resolve: ({ createdAt }) => createdAt.toISOString() }),
    status: t.field({ type: BatchStatus, resolve: ({ status }) => status }),
    errors: t.field({
      type: [RowErrorType],
      description: 'The first 100.',
      resolve: ({ errors }) => errors,
    }),
    total: t.int({
      resolve: ({ counts }) => Object.values(counts).reduce((sum, count) => sum + count, 0),
    }),
    drafts: t.int({ resolve: ({ counts }) => counts.draft ?? 0 }),
    inReview: t.int({ resolve: ({ counts }) => counts.review ?? 0 }),
    published: t.int({ resolve: ({ counts }) => counts.published ?? 0 }),
    steps: t.field({
      type: [BatchStep],
      description: 'What the one who asks can do with it now.',
      resolve: (batch, _args, { viewer }) => batchStepsOf(viewer, batch),
    }),
  }),
});

const ApiKeyType = builder.objectRef<ApiKey>('ApiKey').implement({
  description: 'What a program from outside uses to propose changes.',
  fields: (t) => ({
    id: t.exposeID('id'),
    name: t.exposeString('name'),
    author: t.exposeString('author', { description: 'The program acts for them.' }),
    canPublish: t.exposeBoolean('canPublish', {
      description: 'Whether what it sends reaches the map without a review.',
    }),
    expiresAt: t.string({ resolve: ({ expiresAt }) => expiresAt.toISOString() }),
    lastUsedAt: t.string({
      nullable: true,
      resolve: ({ lastUsedAt }) => lastUsedAt?.toISOString(),
    }),
    revoked: t.exposeBoolean('revoked'),
  }),
});
const NewApiKey = builder.objectRef<{ apiKey: ApiKey; secret: string }>('NewApiKey').implement({
  fields: (t) => ({
    apiKey: t.field({ type: ApiKeyType, resolve: ({ apiKey }) => apiKey }),
    secret: t.exposeString('secret', { description: 'It cannot be seen again.' }),
  }),
});

/** The code goes first. The enum is for the clients from before it. */
function readType<Input extends { type?: unknown; typeCode?: string | null | undefined }>({
  type,
  typeCode,
  ...change
}: Input) {
  const code = typeCode ?? type;
  if (typeof code !== 'string') throw badInput('"typeCode" is missing');
  return { ...change, type: code };
}

const ChangeFilter = builder.inputType('ChangeFilter', {
  description: 'What is empty asks for nothing.',
  fields: (t) => ({
    text: t.string({ description: 'Part of a name, in any case and without accents.' }),
    status: t.field({ type: ChangeStatus }),
    mine: t.boolean({ description: 'Only the ones of whoever asks.' }),
    about: t.string({
      description:
        'The slug of a state, a region or a city. Only the changes to it, to its relations or to what was merged into it. The list of files does not use it.',
    }),
  }),
});
const readFilter = (
  filter: typeof ChangeFilter.$inferInput | null | undefined,
  viewer: string,
): ListFilter => ({ ...filter, author: filter?.mine ? viewer : null });

const isStateChange = (change: Change): change is StateChange => change.kind === 'state';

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
    apiKeys: t.field({
      type: [ApiKeyType],
      description: 'Only for administrators.',
      resolve: (_root, _args, { viewer, database }) => {
        requireRole(viewer, 'admin');
        return listApiKeys(database);
      },
    }),
    proposedChanges: t.field({
      type: [ChangeType],
      description:
        'Only for members. The ones in review go first, and then the last ones that someone touched. The ones that came in a file are only there with `batch`, with a text or with `about`.',
      args: {
        first: t.arg.int({ defaultValue: 50 }),
        skip: t.arg.int({ defaultValue: 0 }),
        batch: t.arg.id({
          description: 'Only the ones of this file, in its order and without filters.',
        }),
        filter: t.arg({ type: ChangeFilter }),
      },
      complexity: ({ first }) => ({ field: 1, multiplier: first ?? 50 }),
      resolve: (_root, { first, skip, batch, filter }, { viewer, database }) => {
        const { id } = requireRole(viewer, 'reader');
        const [size, start] = [page(first ?? 50, MAX_PAGE), Math.max(skip ?? 0, 0)];
        return batch
          ? listBatchChanges(database, batch, size, start)
          : listChanges(database, size, start, readFilter(filter, id));
      },
    }),
    batches: t.field({
      type: [BatchType],
      description:
        'Only for members. The ones with changes in review go first, and then the last ones. With a status, the ones that have some change in it.',
      args: {
        first: t.arg.int({ defaultValue: 20 }),
        skip: t.arg.int({ defaultValue: 0 }),
        filter: t.arg({ type: ChangeFilter }),
      },
      complexity: ({ first }) => ({ field: 1, multiplier: first ?? 20 }),
      resolve: (_root, { first, skip, filter }, { viewer, database }) => {
        const { id } = requireRole(viewer, 'reader');
        const [size, start] = [page(first ?? 20, MAX_PAGE), Math.max(skip ?? 0, 0)];
        return listBatches(database, size, start, readFilter(filter, id));
      },
    }),
    batch: t.field({
      type: BatchType,
      nullable: true,
      description: 'Only for members, and for the program that sent it.',
      args: { id: t.arg.id({ required: true }) },
      resolve: async (_root, { id }, { viewer, program, database }) => {
        if (!program) requireRole(viewer, 'reader');
        const batch = await findBatch(database, id);
        return program && batch?.apiKeyId !== program.keyId ? null : batch;
      },
    }),
    changes: t.field({
      type: [StateChangeType],
      deprecationReason: 'Use `proposedChanges`, which also has cities and relations.',
      args: { first: t.arg.int({ defaultValue: 50 }) },
      complexity: ({ first }) => ({ field: 1, multiplier: first ?? 50 }),
      resolve: async (_root, { first }, { viewer, database }) => {
        requireRole(viewer, 'reader');
        return (await listChanges(database, page(first ?? 50, MAX_PAGE))).filter(isStateChange);
      },
    }),
    disputes: t.field({
      type: [DisputeType],
      description: 'Of all the years, by name.',
      complexity: { field: 1, multiplier: 50 },
      resolve: (_root, _args, { database }) => listDisputes(database),
    }),
    dispute: t.field({
      type: DisputeType,
      nullable: true,
      args: { slug: t.arg.string({ required: true }) },
      resolve: (_root, { slug }, { database }) => findDispute(database, slug),
    }),
    placeNames: t.field({
      type: [PlaceNameType],
      description: 'Of places and of peoples, of all the years, by name.',
      complexity: { field: 1, multiplier: 50 },
      resolve: (_root, _args, { database }) => listPlaceNames(database),
    }),
    placeName: t.field({
      type: PlaceNameType,
      nullable: true,
      args: { slug: t.arg.string({ required: true }) },
      resolve: (_root, { slug }, { database }) => findPlaceName(database, slug),
    }),
    resources: t.field({
      type: [ResourceType],
      description: 'By title.',
      complexity: { field: 1, multiplier: 50 },
      resolve: (_root, _args, { database }) => listResources(database),
    }),
    resource: t.field({
      type: ResourceType,
      nullable: true,
      args: { slug: t.arg.string({ required: true }) },
      resolve: (_root, { slug }, { database }) => findResource(database, slug),
    }),
    routes: t.field({
      type: [RouteType],
      description: 'Of all the years, by name.',
      complexity: { field: 1, multiplier: 50 },
      resolve: (_root, _args, { database }) => listRoutes(database),
    }),
    route: t.field({
      type: RouteType,
      nullable: true,
      args: { slug: t.arg.string({ required: true }) },
      resolve: (_root, { slug }, { database }) => findRoute(database, slug),
    }),
    routeSubtypes: t.field({
      type: [RouteSubtypeType],
      resolve: (_root, _args, { database }) => listRouteSubtypes(database),
    }),
    events: t.field({
      type: [EventType],
      description: 'Of all the years, by name.',
      complexity: { field: 1, multiplier: 50 },
      resolve: (_root, _args, { database }) => listEvents(database),
    }),
    event: t.field({
      type: EventType,
      nullable: true,
      args: { slug: t.arg.string({ required: true }) },
      resolve: (_root, { slug }, { database }) => findEvent(database, slug),
    }),
    wars: t.field({
      type: [WarType],
      description: 'Of all the years, by name.',
      complexity: { field: 1, multiplier: 50 },
      resolve: (_root, _args, { database }) => listWars(database),
    }),
    war: t.field({
      type: WarType,
      nullable: true,
      args: { slug: t.arg.string({ required: true }) },
      resolve: (_root, { slug }, { database }) => findWar(database, slug),
    }),
    campaigns: t.field({
      type: [CampaignType],
      description: 'Of all the years, by name.',
      complexity: { field: 1, multiplier: 50 },
      resolve: (_root, _args, { database }) => listCampaigns(database),
    }),
    campaign: t.field({
      type: CampaignType,
      nullable: true,
      args: { slug: t.arg.string({ required: true }) },
      resolve: (_root, { slug }, { database }) => findCampaign(database, slug),
    }),
    relationTypes: t.field({
      type: [RelationKinds],
      resolve: (_root, _args, { database }) => listRelationTypes(database),
    }),
    proposedChange: t.field({
      type: ChangeType,
      nullable: true,
      description: 'Only for members, and for the program that sent it.',
      args: { id: t.arg.id({ required: true }) },
      resolve: async (_root, { id }, { viewer, program, database }) => {
        if (!program) requireRole(viewer, 'reader');
        const change = await findChange(database, id);
        return program && change?.apiKeyId !== program.keyId ? null : change;
      },
    }),
    change: t.field({
      type: StateChangeType,
      nullable: true,
      deprecationReason: 'Use `proposedChange`, which also finds cities and relations.',
      args: { id: t.arg.id({ required: true }) },
      resolve: async (_root, { id }, { viewer, database }) => {
        requireRole(viewer, 'reader');
        const change = await findChange(database, id);
        return change && isStateChange(change) ? change : null;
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
          throw badInput('"text" is too long');
        }
        return searchEntities(database, text, page(first ?? 10, 50));
      },
    }),
  }),
});

const PROPOSE =
  'For programs, with a key. It goes to review, or to the map if the key can publish.';
const IDEMPOTENCY =
  'Anything that names this change for you. Sending it again returns the same change.';
const SAVE = 'Creates a draft or, with an id, replaces the content of one.';
builder.mutationType({
  description:
    'Programs propose changes with a key. The rest is only for members: editors prepare changes, and administrators manage members.',
  fields: (t) => ({
    proposeStateChange: t.field({
      type: ChangeType,
      description: PROPOSE,
      args: {
        change: t.arg({ type: StateChangeInput, required: true }),
        idempotencyKey: t.arg.string({ description: IDEMPOTENCY }),
      },
      resolve: (_root, { change, idempotencyKey }, { program, database }) => {
        const from = requireProgram(program);
        return propose(database, from, idempotencyKey, (transaction, origin) =>
          saveStateChange(transaction, from.member, null, change, origin),
        );
      },
    }),
    proposeCityChange: t.field({
      type: ChangeType,
      description: PROPOSE,
      args: {
        change: t.arg({ type: CityChangeInput, required: true }),
        idempotencyKey: t.arg.string({ description: IDEMPOTENCY }),
      },
      resolve: (_root, { change, idempotencyKey }, { program, database }) => {
        const from = requireProgram(program);
        return propose(database, from, idempotencyKey, (transaction, origin) =>
          saveCityChange(transaction, from.member, null, change, origin),
        );
      },
    }),
    proposeRelationChange: t.field({
      type: ChangeType,
      description: PROPOSE,
      args: {
        change: t.arg({ type: RelationChangeInput, required: true }),
        idempotencyKey: t.arg.string({ description: IDEMPOTENCY }),
      },
      resolve: (_root, { change, idempotencyKey }, { program, database }) => {
        const from = requireProgram(program);
        return propose(database, from, idempotencyKey, (transaction, origin) =>
          saveRelationChange(transaction, from.member, null, readType(change), origin),
        );
      },
    }),
    proposeNameChange: t.field({
      type: ChangeType,
      description: PROPOSE,
      args: {
        change: t.arg({ type: NameChangeInput, required: true }),
        idempotencyKey: t.arg.string({ description: IDEMPOTENCY }),
      },
      resolve: (_root, { change, idempotencyKey }, { program, database }) => {
        const from = requireProgram(program);
        return propose(database, from, idempotencyKey, (transaction, origin) =>
          saveNameChange(transaction, from.member, null, change, origin),
        );
      },
    }),
    saveStateChange: t.field({
      type: StateChangeType,
      description: SAVE,
      args: { id: t.arg.id(), change: t.arg({ type: StateChangeInput, required: true }) },
      resolve: (_root, { id, change }, { viewer, database }) =>
        saveStateChange(database, requireRole(viewer, 'editor'), id ?? null, change),
    }),
    saveCityChange: t.field({
      type: ChangeType,
      description: SAVE,
      args: { id: t.arg.id(), change: t.arg({ type: CityChangeInput, required: true }) },
      resolve: (_root, { id, change }, { viewer, database }) =>
        saveCityChange(database, requireRole(viewer, 'editor'), id ?? null, change),
    }),
    saveRelationChange: t.field({
      type: ChangeType,
      description: SAVE,
      args: { id: t.arg.id(), change: t.arg({ type: RelationChangeInput, required: true }) },
      resolve: (_root, { id, change }, { viewer, database }) =>
        saveRelationChange(database, requireRole(viewer, 'editor'), id ?? null, readType(change)),
    }),
    saveNameChange: t.field({
      type: ChangeType,
      description: SAVE,
      args: { id: t.arg.id(), change: t.arg({ type: NameChangeInput, required: true }) },
      resolve: (_root, { id, change }, { viewer, database }) =>
        saveNameChange(database, requireRole(viewer, 'editor'), id ?? null, change),
    }),
    saveKindChange: t.field({
      type: ChangeType,
      description: SAVE,
      args: { id: t.arg.id(), change: t.arg({ type: KindChangeInput, required: true }) },
      resolve: (_root, { id, change }, { viewer, database }) =>
        saveKindChange(database, requireRole(viewer, 'editor'), id ?? null, change),
    }),
    saveDescriptionChange: t.field({
      type: ChangeType,
      description: SAVE,
      args: { id: t.arg.id(), change: t.arg({ type: DescriptionChangeInput, required: true }) },
      resolve: (_root, { id, change }, { viewer, database }) =>
        saveDescriptionChange(database, requireRole(viewer, 'editor'), id ?? null, change),
    }),
    saveColourChange: t.field({
      type: ChangeType,
      description: SAVE,
      args: { id: t.arg.id(), change: t.arg({ type: ColourChangeInput, required: true }) },
      resolve: (_root, { id, change }, { viewer, database }) =>
        saveColourChange(database, requireRole(viewer, 'editor'), id ?? null, change),
    }),
    saveDisputeChange: t.field({
      type: ChangeType,
      description: SAVE,
      args: { id: t.arg.id(), change: t.arg({ type: DisputeChangeInput, required: true }) },
      resolve: (_root, { id, change }, { viewer, database }) =>
        saveDisputeChange(database, requireRole(viewer, 'editor'), id ?? null, change),
    }),
    savePlaceNameChange: t.field({
      type: ChangeType,
      description: SAVE,
      args: { id: t.arg.id(), change: t.arg({ type: PlaceNameChangeInput, required: true }) },
      resolve: (_root, { id, change }, { viewer, database }) =>
        savePlaceNameChange(database, requireRole(viewer, 'editor'), id ?? null, change),
    }),
    saveResourceChange: t.field({
      type: ChangeType,
      description: SAVE,
      args: { id: t.arg.id(), change: t.arg({ type: ResourceChangeInput, required: true }) },
      resolve: (_root, { id, change }, { viewer, database }) =>
        saveResourceChange(database, requireRole(viewer, 'editor'), id ?? null, change),
    }),
    saveRouteChange: t.field({
      type: ChangeType,
      description: SAVE,
      args: { id: t.arg.id(), change: t.arg({ type: RouteChangeInput, required: true }) },
      resolve: (_root, { id, change }, { viewer, database }) =>
        saveRouteChange(database, requireRole(viewer, 'editor'), id ?? null, change),
    }),
    saveEventChange: t.field({
      type: ChangeType,
      description: SAVE,
      args: { id: t.arg.id(), change: t.arg({ type: EventChangeInput, required: true }) },
      resolve: (_root, { id, change }, { viewer, database }) =>
        saveEventChange(database, requireRole(viewer, 'editor'), id ?? null, change),
    }),
    saveWarChange: t.field({
      type: ChangeType,
      description: SAVE,
      args: { id: t.arg.id(), change: t.arg({ type: WarChangeInput, required: true }) },
      resolve: (_root, { id, change }, { viewer, database }) =>
        saveWarChange(database, requireRole(viewer, 'editor'), id ?? null, change),
    }),
    saveCampaignChange: t.field({
      type: ChangeType,
      description: SAVE,
      args: { id: t.arg.id(), change: t.arg({ type: CampaignChangeInput, required: true }) },
      resolve: (_root, { id, change }, { viewer, database }) =>
        saveCampaignChange(database, requireRole(viewer, 'editor'), id ?? null, change),
    }),
    saveStagesChange: t.field({
      type: ChangeType,
      description: SAVE,
      args: { id: t.arg.id(), change: t.arg({ type: StagesChangeInput, required: true }) },
      resolve: (_root, { id, change }, { viewer, database }) =>
        saveStagesChange(database, requireRole(viewer, 'editor'), id ?? null, change),
    }),
    stepChange: t.field({
      type: ChangeType,
      description: 'Sends a change to review, publishes it, or any other step in its `steps`.',
      args: {
        id: t.arg.id({ required: true }),
        step: t.arg({ type: ChangeStep, required: true }),
        note: t.arg.string({ description: 'It stays in the history.' }),
      },
      resolve: (_root, { id, step, note }, { viewer, database }) =>
        stepChange(database, requireRole(viewer, 'editor'), id, step, note ?? ''),
    }),
    stepBatch: t.field({
      type: BatchType,
      description:
        'The same with all the changes of a file or a transfer. If one cannot move, none moves.',
      args: {
        id: t.arg.id({ required: true }),
        step: t.arg({ type: BatchStep, required: true }),
        note: t.arg.string({ description: 'It stays in the history of each change.' }),
      },
      resolve: (_root, { id, step, note }, { viewer, database }) =>
        stepBatch(database, requireRole(viewer, 'editor'), id, step, note ?? ''),
    }),
    saveMergeChange: t.field({
      type: ChangeType,
      description: SAVE,
      args: { id: t.arg.id(), change: t.arg({ type: MergeChangeInput, required: true }) },
      resolve: (_root, { id, change }, { viewer, database }) =>
        saveMergeChange(database, requireRole(viewer, 'editor'), id ?? null, change),
    }),
    mergeStates: t.field({
      type: BatchType,
      description:
        'Prepares as drafts that several states become one: a merge for each of the others, and the stages that keep their names.',
      args: { merge: t.arg({ type: StateMergeInput, required: true }) },
      resolve: (_root, { merge }, { viewer, database }) =>
        mergeStates(database, requireRole(viewer, 'editor'), merge),
    }),
    transferRegion: t.field({
      type: BatchType,
      description:
        'Prepares as drafts all that changes when a region goes to another state: its links, and the borders of the states that lose and gain it.',
      args: { transfer: t.arg({ type: RegionTransferInput, required: true }) },
      resolve: (_root, { transfer: { typeCode, ...transfer } }, { viewer, database }) =>
        transferRegion(database, requireRole(viewer, 'editor'), { ...transfer, type: typeCode }),
    }),
    deleteChange: t.field({
      type: 'ID',
      description: 'Only a draft that has never been published. Returns its id.',
      args: { id: t.arg.id({ required: true }) },
      resolve: (_root, { id }, { viewer, database }) =>
        deleteChange(database, requireRole(viewer, 'editor'), id),
    }),
    createApiKey: t.field({
      type: NewApiKey,
      args: {
        name: t.arg.string({ required: true }),
        canPublish: t.arg.boolean({ required: true }),
        days: t.arg.int({ required: true, description: 'Until it expires, at most 365.' }),
      },
      resolve: (_root, args, { viewer, database }) =>
        createApiKey(database, requireRole(viewer, 'admin'), args),
    }),
    revokeApiKey: t.field({
      type: ApiKeyType,
      description: 'It stops working at once. What it sent stays.',
      args: { id: t.arg.id({ required: true }) },
      resolve: (_root, { id }, { viewer, database }) => {
        requireRole(viewer, 'admin');
        return revokeApiKey(database, id);
      },
    }),
    addRelationType: t.field({
      type: RelationKinds,
      description: 'Only for administrators.',
      args: {
        name: t.arg.string({ required: true, description: 'In Spanish: "Vasallo de".' }),
        inverse: t.arg.string({
          description: 'From the other side. Nothing if it is the same, as in an alliance.',
        }),
        subject: t.arg({ type: EntityKind, required: true }),
        object: t.arg({ type: EntityKind, required: true }),
      },
      resolve: (_root, args, { viewer, database }) => {
        requireRole(viewer, 'admin');
        return addRelationType(database, args);
      },
    }),
    deleteRelationType: t.field({
      type: 'String',
      description: 'Only one that a member added and nobody has used. Returns its code.',
      args: { code: t.arg.string({ required: true }) },
      resolve: (_root, { code }, { viewer, database }) => {
        requireRole(viewer, 'admin');
        return deleteRelationType(database, code);
      },
    }),
    addRouteSubtype: t.field({
      type: RouteSubtypeType,
      description: 'Only for administrators.',
      args: {
        kind: t.arg({ type: RouteKindType, required: true }),
        name: t.arg.string({ required: true, description: 'In Spanish.' }),
      },
      resolve: (_root, { kind, name }, { viewer, database }) => {
        requireRole(viewer, 'admin');
        return addRouteSubtype(database, kind, name);
      },
    }),
    deleteRouteSubtype: t.field({
      type: 'String',
      description: 'Only one that a member added and nobody has used. Returns its code.',
      args: { code: t.arg.string({ required: true }) },
      resolve: (_root, { code }, { viewer, database }) => {
        requireRole(viewer, 'admin');
        return deleteRouteSubtype(database, code);
      },
    }),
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
          throw badInput('The member is not active');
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
