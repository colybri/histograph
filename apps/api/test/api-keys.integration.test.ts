import { afterAll, beforeAll, expect, it } from 'vitest';
import { code, type Panel, startPanel } from './panel.ts';

let panel: Panel;
let admin: { id: string; cookie: string };
let editor: { id: string; cookie: string };

beforeAll(async () => {
  panel = await startPanel();
  admin = await panel.enter('grace', 'admin');
  editor = await panel.enter('emma', 'editor');
});
afterAll(() => panel?.close());

const create = (cookie: string, canPublish = false, days = 30) =>
  panel.ask(
    `mutation ($canPublish: Boolean!, $days: Int!) {
      createApiKey(name: "Museum", canPublish: $canPublish, days: $days) {
        secret apiKey { id name author canPublish revoked lastUsedAt }
      }
    }`,
    cookie,
    {},
    { canPublish, days },
  );
const newKey = async (canPublish?: boolean) =>
  (await create(admin.cookie, canPublish)).data.createApiKey as {
    secret: string;
    apiKey: { id: string };
  };

const city = {
  newCity: { name: 'Gadir', englishName: 'Gades' },
  ...{ from: -800, to: 100, longitude: -6.3, latitude: 36.53, since: 'FOUNDED' },
  source: { title: 'An atlas', locator: 'p. 3' },
};
const propose = async (secret: string, idempotencyKey?: string, change: object = city) => {
  const answer = await panel.ask(
    `mutation ($change: CityChangeInput!, $idempotencyKey: String) {
      proposeCityChange(change: $change, idempotencyKey: $idempotencyKey) {
        id status author apiKey steps
      }
    }`,
    '',
    { authorization: `Bearer ${secret}` },
    { change, idempotencyKey },
  );
  return answer.data?.proposeCityChange ?? code(answer);
};

it('only lets administrators create keys, and does not keep the secret', async () => {
  expect(code(await create(editor.cookie))).toBe('FORBIDDEN');
  expect(code(await create(admin.cookie, false, 1000))).toBe('BAD_INPUT');
  const { secret, apiKey } = await newKey();
  expect(secret).toMatch(/^hg_[\w-]{43}$/);
  expect(apiKey).toMatchObject({ name: 'Museum', author: 'grace', revoked: false });
  const rows = await panel.database.selectFrom('api_key').selectAll().execute();
  expect(JSON.stringify(rows)).not.toContain(secret);
});

it('sends to review what a program proposes, or to the map if its key can publish', async () => {
  const { secret } = await newKey();
  expect(await propose(secret)).toMatchObject({
    ...{ status: 'REVIEW', author: 'grace', apiKey: 'Museum', steps: [] },
  });
  const trusted = await newKey(true);
  expect(await propose(trusted.secret)).toMatchObject({ status: 'PUBLISHED' });
});

it('does not duplicate what is sent again, even at once', async () => {
  const { secret } = await newKey();
  const sent = await Promise.all([1, 2, 3].map(() => propose(secret, 'gadir')));
  expect(new Set(sent.map(({ id }) => id)).size).toBe(1);
  const other = await newKey();
  expect((await propose(other.secret, 'gadir')).id).not.toBe(sent[0].id);
});

it('leaves nothing behind when something is wrong', async () => {
  const { secret } = await newKey();
  const count = () => panel.database.selectFrom('change').select('id').execute();
  const before = await count();
  expect(await propose(secret, 'wrong', { ...city, latitude: 100 })).toBe('BAD_INPUT');
  expect(await count()).toHaveLength(before.length);
  expect(await propose(secret, 'wrong')).toMatchObject({ status: 'REVIEW' });
});

it('gives a program nothing but its own changes', async () => {
  const [mine, other] = [await newKey(true), await newKey()];
  const headers = { authorization: `Bearer ${mine.secret}` };
  const { id } = await propose(mine.secret);
  const { id: foreign } = await propose(other.secret);
  const see = async (change: string) =>
    (await panel.ask(`{ proposedChange(id: "${change}") { status } }`, '', headers)).data;
  expect(await see(id)).toEqual({ proposedChange: { status: 'PUBLISHED' } });
  expect(await see(foreign)).toEqual({ proposedChange: null });

  for (const query of [
    '{ members { id } }',
    '{ apiKeys { id } }',
    '{ proposedChanges { id } }',
    `mutation { stepChange(id: "${id}", step: UNDO) { id } }`,
    `mutation { revokeApiKey(id: "${mine.apiKey.id}") { id } }`,
  ]) {
    // Not even with the cookie of an administrator next to it.
    expect(code(await panel.ask(query, admin.cookie, headers))).toBe('FORBIDDEN');
  }
  // And a member needs a key to use what is for programs.
  expect(await propose('')).toBe('INVALID_KEY');
});

it('refuses a key that is wrong, revoked, expired or of someone without access', async () => {
  expect(await propose(`hg_${'a'.repeat(43)}`)).toBe('INVALID_KEY');

  const revoked = await newKey();
  const revoke = `mutation { revokeApiKey(id: "${revoked.apiKey.id}") { revoked } }`;
  expect((await panel.ask(revoke, admin.cookie)).data.revokeApiKey).toEqual({ revoked: true });
  expect(await propose(revoked.secret)).toBe('INVALID_KEY');

  const { secret, apiKey } = await newKey(true);
  const set = (table: 'api_key' | 'member', id: string, values: object) =>
    panel.database.updateTable(table).set(values).where('id', '=', id).execute();
  await set('api_key', apiKey.id, { expires_at: new Date(Date.now() - 1000) });
  expect(await propose(secret)).toBe('INVALID_KEY');
  await set('api_key', apiKey.id, { expires_at: new Date(Date.now() + 60_000) });

  await set('member', admin.id, { role: 'editor' });
  expect(await propose(secret)).toBe('FORBIDDEN');
  await set('member', admin.id, { role: 'admin', active: false });
  expect(await propose(secret)).toBe('INVALID_KEY');
});
