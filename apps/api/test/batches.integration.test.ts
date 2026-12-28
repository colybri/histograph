import { afterAll, beforeAll, expect, it } from 'vitest';
import { code, type Panel, startPanel } from './panel.ts';

let panel: Panel;
const people = {} as Record<'admin' | 'editor' | 'reader', { id: string; cookie: string }>;

beforeAll(async () => {
  panel = await startPanel();
  people.admin = await panel.enter('grace', 'admin');
  people.editor = await panel.enter('emma', 'editor');
  people.reader = await panel.enter('rosa', 'reader');
  await panel.database
    .insertInto('entity')
    .values([
      { id: crypto.randomUUID(), kind: 'polity', slug: 'rome', status: 'published' },
      { id: crypto.randomUUID(), kind: 'city', slug: 'rome-city', status: 'published' },
    ])
    .execute();
});
afterAll(() => panel?.close());

const cities = (...names: string[]) =>
  [
    'name,englishName,from,to,latitude,longitude,since,sourceTitle',
    ...names.map((name) => `${name},${name},800 BC,100,36.53,-6.3,founded,An atlas`),
  ].join('\n');
const send = (payload: string, headers: Record<string, string>, type = 'text/csv') =>
  panel.app.inject({
    ...{ method: 'POST', url: '/batches?name=cities.csv', payload },
    headers: { origin: 'https://admin.example.org', 'content-type': type, ...headers },
  });
const BATCH = 'status total inReview published steps errors { row column problem }';
async function read(id: string, headers: Record<string, string> = { cookie: people.admin.cookie }) {
  const { cookie = '', ...rest } = headers;
  return (await panel.ask(`{ batch(id: "${id}") { ${BATCH} } }`, cookie, rest)).data.batch;
}
async function finished(id: string) {
  return expect
    .poll(async () => (await read(id)).status, { timeout: 10_000 })
    .not.toBe('WAITING')
    .then(() => read(id));
}
const upload = async (payload: string, headers = { cookie: people.editor.cookie }) => {
  const { id } = (await send(payload, headers)).json();
  return { id: id as string, ...(await finished(id)) };
};
const step = async (id: string, name: string, who: keyof typeof people = 'admin', note = '') => {
  const answer = await panel.ask(
    `mutation ($note: String) { stepBatch(id: "${id}", step: ${name}, note: $note) { ${BATCH} } }`,
    people[who].cookie,
    {},
    { note },
  );
  return answer.data?.stepBatch ?? code(answer);
};
const newKey = async (canPublish: boolean) => {
  const answer = await panel.ask(
    `mutation { createApiKey(name: "Museum", canPublish: ${canPublish}, days: 1) { secret } }`,
    people.admin.cookie,
  );
  return { authorization: `Bearer ${answer.data.createApiKey.secret}` };
};

it('keeps as drafts all the changes of a file, and moves them together', async () => {
  const { id, ...drafts } = await upload(cities('Gadir', 'Malaka', 'Abdera'));
  expect(drafts).toMatchObject({ status: 'DONE', total: 3, inReview: 0, steps: ['SUBMIT'] });
  const batch = await step(id, 'SUBMIT', 'editor');
  expect(batch).toEqual({
    ...{ status: 'DONE', total: 3, inReview: 3, published: 0, errors: [] },
    steps: [],
  });
  const list = async (args: string) =>
    (
      await panel.ask(`{ proposedChanges(${args}) { name batchRow } }`, people.reader.cookie)
    ).data.proposedChanges.map(({ name }: { name: string }) => name);
  expect(await list(`batch: "${id}"`)).toEqual(['Gadir', 'Malaka', 'Abdera']);
  expect(await list(`batch: "${id}", first: 1, skip: 1`)).toEqual(['Malaka']);
  expect(await list('first: 50')).toEqual([]);

  expect(await step(id, 'PUBLISH', 'editor')).toBe('FORBIDDEN');
  expect(await step(id, 'REJECT')).toBe('BAD_INPUT');
  expect(await step(id, 'PUBLISH')).toMatchObject({ published: 3, steps: ['UNDO'] });
  expect(await step(id, 'UNDO')).toMatchObject({ published: 0, steps: [] });

  const other = await upload(cities('Sexi'));
  await step(other.id, 'SUBMIT', 'editor');
  expect(await step(other.id, 'REJECT', 'admin', 'Which page?')).toMatchObject({ inReview: 0 });
});

it('brings a new state with all its borders and stages, its sites and its routes', async () => {
  const feature = (properties: object, geometry: object) => ({
    ...{ type: 'Feature', geometry },
    properties: { sourceTitle: 'An atlas', ...properties },
  });
  const culture = {
    ...{ kind: 'culture', name: 'El Argar', englishName: 'Argaric culture' },
    ...{ description: 'Of the Bronze Age.', precision: 'approximate' },
  };
  const land = (size: number) => ({
    type: 'Polygon',
    coordinates: [
      [
        [-2, 37],
        [size - 2, 37],
        [size - 2, 38],
        [-2, 37],
      ],
    ],
  });
  const file = {
    type: 'FeatureCollection',
    features: [
      // Before the state that it belongs to.
      feature(
        {
          ...{ kind: 'trade', name: 'Ruta del cobre', states: 'El Argar', resource: 'Cobre' },
          ...{ from: '2000 BC', to: '1550 BC' },
        },
        {
          type: 'LineString',
          coordinates: [
            [-2, 37],
            [-1.5, 37.8],
          ],
        },
      ),
      feature(
        {
          ...{ ...culture, from: '2200 BC', to: '1951 BC', stageTo: '2000 BC' },
          ...{ stage: 'Origen', stageEnglishName: 'Origin', stageDescription: 'By the coast.' },
        },
        land(1),
      ),
      feature(
        {
          ...{ ...culture, from: '1950 BC', to: '1550 BC' },
          ...{ stage: 'Expansión', stageEnglishName: 'Expansion' },
        },
        land(2),
      ),
      feature(
        {
          ...{ kind: 'site', name: 'La Bastida', englishName: 'La Bastida', since: 'occupied' },
          ...{ from: '2200 BC', to: '1550 BC' },
        },
        { type: 'Point', coordinates: [-1.56, 37.76] },
      ),
    ],
  };
  const { cookie } = people.editor;
  const { id } = (await send(JSON.stringify(file), { cookie }, 'application/geo+json')).json();
  expect(await finished(id)).toMatchObject({ status: 'DONE', total: 5, errors: [] });
  const list = async () => {
    const answer = await panel.ask(
      `{ proposedChanges(batch: "${id}", first: 9) {
          __typename id slug addedBy name from to
          ... on StateChange { isCulture newDescription }
          ... on CityChange { isSite }
          ... on StagesChange { stages { name from to description } }
          ... on RouteChange { routeKind resource states { slug addedBy name } }
        } }`,
      cookie,
    );
    expect(answer.errors).toBeUndefined();
    return answer.data.proposedChanges;
  };
  const [route, first, stages, second, site] = await list();
  expect(first).toMatchObject({
    ...{ __typename: 'StateChange', slug: null, addedBy: null, isCulture: true },
    newDescription: 'Of the Bronze Age.',
  });
  // The rest is about what the first one adds, which is not on the map yet.
  const added = { slug: null, addedBy: first.id, name: 'El Argar' };
  expect(second).toMatchObject({ __typename: 'StateChange', ...added, isCulture: true });
  expect(stages).toMatchObject({
    ...added,
    stages: [
      { name: 'Origen', from: -2199, to: -1999, description: 'By the coast.' },
      { name: 'Expansión', from: -1949, to: -1549, description: null },
    ],
  });
  expect(site).toMatchObject({ __typename: 'CityChange', isSite: true, addedBy: null });
  expect(route).toMatchObject({
    ...{ __typename: 'RouteChange', routeKind: 'TRADE', resource: 'Cobre' },
    states: [added],
  });

  const remove = await panel.ask(`mutation { deleteChange(id: "${first.id}") }`, cookie);
  expect(code(remove)).toBe('IN_USE');
  await step(id, 'SUBMIT', 'editor');
  const alone = await panel.ask(
    `mutation { stepChange(id: "${second.id}", step: PUBLISH) { status } }`,
    people.admin.cookie,
  );
  expect(code(alone)).toBe('NOT_ON_MAP');
  expect(await step(id, 'PUBLISH')).toMatchObject({ published: 5 });
  const undone = await panel.ask(
    `mutation { stepChange(id: "${first.id}", step: UNDO) { status } }`,
    people.admin.cookie,
  );
  expect(code(undone)).toBe('IN_USE');
  expect(await step(id, 'UNDO')).toMatchObject({ published: 0 });
});

it('saves nothing if a row is wrong, and says which one', async () => {
  const file = [
    'slug,type,object,from,to,sourceTitle',
    'rome-city,capital_of,rome,1,100,An atlas',
    'rome-city,capital_of,carthage,1,100,An atlas',
    'rome,capital_of,rome,1,100,An atlas',
    'rome-city,friend_of,rome,1,100,An atlas',
    'rome-city,capital_of,rome,1,3000,An atlas',
    'rome-city,capital_of,rome,1,,An atlas',
  ].join('\n');
  expect(await upload(file)).toMatchObject({
    ...{ status: 'FAILED', total: 0, steps: [] },
    errors: [
      { row: 3, column: 'object', problem: 'NOT_ON_MAP' },
      { row: 4, column: 'slug', problem: 'NOT_ON_MAP' },
      { row: 5, column: 'type', problem: 'NOT_AN_OPTION' },
      { row: 6, column: 'to', problem: 'NOT_A_YEAR' },
      { row: 7, column: 'to', problem: 'MISSING' },
    ],
  });
});

it('takes the files of a program once, and only shows it its own', async () => {
  const [key, trusted] = [await newKey(false), await newKey(true)];
  const headers = { ...key, 'idempotency-key': 'first' };
  const { id } = (await send(cities('Onoba'), headers)).json();
  expect((await send(cities('Onoba'), headers)).json()).toEqual({ id });
  expect(await finished(id)).toMatchObject({ total: 1, inReview: 1 });
  expect(await read(id, key)).toMatchObject({ total: 1, steps: [] });
  expect(await read(id, trusted)).toBeNull();
  expect(await upload(cities('Carteia'), trusted as never)).toMatchObject({ published: 1 });
});

it('refuses who cannot send files, and what is not one', async () => {
  const { cookie } = people.editor;
  expect((await send(cities('Gadir'), { cookie: people.reader.cookie })).statusCode).toBe(403);
  expect((await send(cities('Gadir'), {})).statusCode).toBe(403);
  const elsewhere = { cookie, origin: 'https://example.org' };
  expect((await send(cities('Gadir'), elsewhere)).statusCode).toBe(403);
  const wrong = { authorization: `Bearer hg_${'a'.repeat(43)}` };
  expect((await send(cities('Gadir'), wrong)).statusCode).toBe(401);
  expect((await send('hello', { cookie }, 'text/plain')).statusCode).toBe(415);
});

it('reads what was waiting when the API starts again', async () => {
  const { id } = await panel.database
    .insertInto('change_batch')
    .values({
      ...{ name: 'left', format: 'csv', content: Buffer.from(cities('Left')) },
      ...{ member_id: people.editor.id, api_key_id: null, idempotency_key: null },
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  const { readBatches } = await import('../src/batches.ts');
  await Promise.all([readBatches(panel.database), readBatches(panel.database)]);
  expect(await read(id)).toMatchObject({ status: 'DONE', total: 1 });
});

it('looks for changes by name, status and author, also the ones of a file', async () => {
  const { id } = await upload(cities('Ébora', 'Olisipo'));
  await step(id, 'SUBMIT', 'editor');
  const draft = await panel.ask(
    `mutation { saveNameChange(change: { slug: "rome", name: "Roma", from: 1, to: 9,
      source: { title: "An atlas", locator: "" } }) { id } }`,
    people.admin.cookie,
  );
  expect(draft.errors).toBeUndefined();
  const names = async (list: string, filter: string, args = '') =>
    (
      await panel.ask(`{ ${list}(${args} filter: { ${filter} }) { name } }`, people.admin.cookie)
    ).data[list].map(({ name }: { name: string }) => name);

  expect(await names('proposedChanges', 'text: " ebo "')).toEqual(['Ébora']);
  expect(await names('proposedChanges', 'text: "ebora", status: DRAFT')).toEqual([]);
  expect(await names('proposedChanges', 'text: "ebora", mine: true')).toEqual([]);
  // A percent sign is a letter like any other.
  expect(await names('proposedChanges', 'text: "%"')).toEqual([]);
  // What waits for a review goes first, although the other is later.
  expect(await names('proposedChanges', 'text: "o"')).toEqual(
    expect.arrayContaining(['Olisipo', 'rome']),
  );
  expect((await names('proposedChanges', 'text: "o"')).at(-1)).not.toBe('Olisipo');
  expect(await names('proposedChanges', 'mine: true')).toEqual(['rome']);

  expect(await names('proposedChanges', 'about: "rome"')).toEqual(['rome']);
  expect(await names('proposedChanges', 'about: "nothing"')).toEqual([]);

  const all = await names('batches', '');
  expect(all.length).toBeGreaterThan(2);
  expect(await names('batches', '', 'first: 1, skip: 1,')).toEqual([all[1]]);
  expect(await names('batches', 'text: "CITIES"')).toEqual(
    all.filter((name: string) => name === 'cities.csv'),
  );
  // The ones of the programs that have a key of hers.
  expect(await names('batches', 'mine: true')).toHaveLength(2);
  const waiting = await names('batches', 'status: REVIEW');
  await step(id, 'PUBLISH');
  expect(await names('batches', 'status: REVIEW')).toHaveLength(waiting.length - 1);
});
