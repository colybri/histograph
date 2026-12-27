import { createDatabase, type Database, migrate } from '@histograph/db';
import { startPostgis } from '@histograph/db/testing';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { buildApp } from '../src/app.ts';
import type { Auth } from '../src/auth.ts';
import { addMember } from '../src/members.ts';
import { PANEL, testAuth } from './panel.ts';

let container: Awaited<ReturnType<typeof startPostgis>>;
let database: Database;
let auth: Auth;
let app: FastifyInstance;

const PASSWORD = 'correct horse battery';
let visitors = 0;
/** Each one has an address of its own, or the limit of attempts would count them together. */
const address = () => `203.0.113.${++visitors}`;

beforeAll(async () => {
  container = await startPostgis();
  database = createDatabase(container.getConnectionUri());
  await migrate(database);
  auth = testAuth(database);
  app = await buildApp({ database, auth, version: 'test', persistedQueries: {} });
});

afterAll(async () => {
  await app?.close();
  await database?.destroy();
  await container?.stop();
});

const post = (path: string, payload: object, headers: Record<string, string> = {}) =>
  app.inject({
    method: 'POST',
    url: path,
    payload,
    headers: { origin: PANEL, 'cf-connecting-ip': address(), ...headers },
  });
const choosePassword = (url: string, newPassword = PASSWORD) =>
  post('/auth/reset-password', { token: url.split('/').at(-1), newPassword });
const signIn = (email: string, password = PASSWORD, headers = {}) =>
  post('/auth/sign-in/email', { email, password }, headers);

const cookieOf = (response: Awaited<ReturnType<typeof post>>) =>
  response.cookies.map(({ name, value }) => `${name}=${encodeURIComponent(value)}`).join('; ');

async function enter(name: string, role: 'reader' | 'editor' | 'admin') {
  const email = `${name}@example.org`;
  const { id } = await addMember(database, { name, email, role });
  expect((await choosePassword((await auth.createLink(id)).url)).statusCode).toBe(200);
  const response = await signIn(email);
  expect(response.statusCode).toBe(200);
  return { id, email, cookie: cookieOf(response) };
}

const ask = async (query: string, cookie = '', headers = {}) =>
  (await post('/graphql', { query }, { cookie, ...headers })).json();
const code = (answer: { errors?: { extensions: { code: string } }[] }) =>
  answer.errors?.[0]?.extensions.code;
const VIEWER = '{ viewer { email role } }';

it('signs in with a safe cookie, and out', async () => {
  const { cookie, email } = await enter('ada', 'admin');
  expect(await ask(VIEWER, cookie)).toEqual({ data: { viewer: { email, role: 'ADMIN' } } });

  const [session] = (await signIn(email)).cookies;
  expect(session).toMatchObject({ httpOnly: true, secure: true, sameSite: 'Lax' });

  expect((await post('/auth/sign-out', {}, { cookie })).statusCode).toBe(200);
  expect(await ask(VIEWER, cookie)).toEqual({ data: { viewer: null } });
});

it('ignores a session that another site uses', async () => {
  const { cookie } = await enter('carol', 'admin');
  const nobody = { data: { viewer: null } };
  expect(await ask(VIEWER, cookie, { origin: 'https://evil.example' })).toEqual(nobody);
  const byAddress = await app.inject({
    url: `/graphql?query=${encodeURIComponent(VIEWER)}`,
    headers: { cookie, origin: PANEL },
  });
  expect(byAddress.json()).toEqual(nobody);
  const out = await post('/auth/sign-out', {}, { cookie, origin: 'https://evil.example' });
  expect(out.statusCode).toBe(403);
});

it('keeps the members and their changes for administrators', async () => {
  const { cookie: admin } = await enter('grace', 'admin');
  const editor = await enter('emma', 'editor');
  const reader = await enter('rosa', 'reader');
  const operations = [
    '{ members { email } }',
    'mutation { addMember(name: "x", email: "x@example.org", role: ADMIN) { url } }',
    `mutation { createAccessLink(memberId: "${editor.id}") { url } }`,
    `mutation { setMemberRole(memberId: "${editor.id}", role: ADMIN) { role } }`,
    `mutation { setMemberActive(memberId: "${editor.id}", active: false) { active } }`,
  ];
  for (const operation of operations) {
    for (const cookie of ['', reader.cookie, editor.cookie]) {
      expect(code(await ask(operation, cookie)), operation).toBe('FORBIDDEN');
    }
  }
  const { data } = await ask('{ members { email role } }', admin);
  expect(data.members).toContainEqual({ email: 'emma@example.org', role: 'EDITOR' });
});

it('adds a member with a link that works once', async () => {
  const { cookie } = await enter('alan', 'admin');
  const add =
    'mutation { addMember(name: "Eva", email: " Eva@Example.org ", role: EDITOR) { url } }';
  const { url } = (await ask(add, cookie)).data.addMember;
  expect(url).toMatch(/^https:\/\/admin\.example\.org\/#\/clave\/[\w-]{43}$/);
  expect(code(await ask(add, cookie))).toBe('ALREADY_EXISTS');

  const { rows } = await database
    .selectFrom('member_link')
    .selectAll()
    .execute()
    .then((links) => ({ rows: JSON.stringify(links) }));
  expect(rows).not.toContain(url.split('/').at(-1));

  expect((await choosePassword(url, 'too short')).json().code).toBe('PASSWORD_TOO_SHORT');
  expect((await choosePassword(url)).statusCode).toBe(200);
  expect((await choosePassword(url)).json().code).toBe('INVALID_TOKEN');
  expect((await signIn('eva@example.org')).statusCode).toBe(200);
});

it('replaces a link, and closes the sessions when the password changes', async () => {
  const { cookie } = await enter('joan', 'admin');
  const { id, email, cookie: old } = await enter('iris', 'reader');
  const create = `mutation { createAccessLink(memberId: "${id}") { url } }`;
  const first = (await ask(create, cookie)).data.createAccessLink.url;
  const second = (await ask(create, cookie)).data.createAccessLink.url;
  expect((await choosePassword(first)).statusCode).toBe(400);
  expect((await choosePassword(second, 'another long password')).statusCode).toBe(200);
  expect(await ask(VIEWER, old)).toEqual({ data: { viewer: null } });
  expect((await signIn(email)).statusCode).toBe(401);
  expect((await signIn(email, 'another long password')).statusCode).toBe(200);
});

it('changes a role at once, and closes the access of a member', async () => {
  const { cookie } = await enter('lise', 'admin');
  const { id, email, cookie: theirs } = await enter('hugo', 'reader');
  await ask(`mutation { setMemberRole(memberId: "${id}", role: EDITOR) { role } }`, cookie);
  expect((await ask(VIEWER, theirs)).data.viewer.role).toBe('EDITOR');

  const { url } = await auth.createLink(id);
  await ask(`mutation { setMemberActive(memberId: "${id}", active: false) { active } }`, cookie);
  expect((await ask(VIEWER, theirs)).data.viewer).toBeNull();
  expect((await choosePassword(url)).statusCode).toBe(400);
  const [closed, wrong] = [await signIn(email), await signIn(email, 'not the password')];
  expect(closed.statusCode).toBe(401);
  expect(closed.json()).toEqual(wrong.json());
});

it('always keeps an administrator', async () => {
  const { id, cookie } = await enter('only', 'admin');
  await database
    .updateTable('member')
    .set({ active: false })
    .where('id', '!=', id)
    .where('role', '=', 'admin')
    .execute();
  const demote = `mutation { setMemberRole(memberId: "${id}", role: READER) { role } }`;
  const close = `mutation { setMemberActive(memberId: "${id}", active: false) { active } }`;
  expect(code(await ask(demote, cookie))).toBe('LAST_ADMIN');
  expect(code(await ask(close, cookie))).toBe('LAST_ADMIN');
  expect((await ask(VIEWER, cookie)).data.viewer.role).toBe('ADMIN');
});

it('nobody can sign up, or use the routes that the panel does not need', async () => {
  const payload = { name: 'x', email: 'x@example.org', password: PASSWORD };
  for (const path of ['sign-up/email', 'update-user', 'request-password-reset']) {
    expect((await post(`/auth/${path}`, payload)).statusCode, path).toBe(404);
  }
});

it('stops who tries many passwords', async () => {
  const from = { 'cf-connecting-ip': '198.51.100.7' };
  const attempts = [];
  for (let i = 0; i < 11; i++) attempts.push(await signIn('ada@example.org', `guess ${i}`, from));
  expect(attempts.slice(0, 10).map(({ statusCode }) => statusCode)).toEqual(Array(10).fill(401));
  expect(attempts[10]?.statusCode).toBe(429);
  expect(Number(attempts[10]?.headers['retry-after'])).toBeGreaterThan(0);
});
