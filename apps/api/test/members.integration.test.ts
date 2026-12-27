import { afterAll, beforeAll, expect, it } from 'vitest';
import { code, PANEL, PASSWORD, type Panel, startPanel } from './panel.ts';

let panel: Panel;
beforeAll(async () => {
  panel = await startPanel();
});
afterAll(() => panel?.close());

const VIEWER = '{ viewer { email role } }';

it('signs in with a safe cookie, and out', async () => {
  const { cookie, email } = await panel.enter('ada', 'admin');
  expect(await panel.ask(VIEWER, cookie)).toEqual({ data: { viewer: { email, role: 'ADMIN' } } });

  const [session] = (await panel.signIn(email)).cookies;
  expect(session).toMatchObject({ httpOnly: true, secure: true, sameSite: 'Lax' });

  expect((await panel.post('/auth/sign-out', {}, { cookie })).statusCode).toBe(200);
  expect(await panel.ask(VIEWER, cookie)).toEqual({ data: { viewer: null } });
});

it('ignores a session that another site uses', async () => {
  const { cookie } = await panel.enter('carol', 'admin');
  const nobody = { data: { viewer: null } };
  expect(await panel.ask(VIEWER, cookie, { origin: 'https://evil.example' })).toEqual(nobody);
  const byAddress = await panel.app.inject({
    url: `/graphql?query=${encodeURIComponent(VIEWER)}`,
    headers: { cookie, origin: PANEL },
  });
  expect(byAddress.json()).toEqual(nobody);
  const out = await panel.post('/auth/sign-out', {}, { cookie, origin: 'https://evil.example' });
  expect(out.statusCode).toBe(403);
});

it('keeps the members and their changes for administrators', async () => {
  const { cookie: admin } = await panel.enter('grace', 'admin');
  const editor = await panel.enter('emma', 'editor');
  const reader = await panel.enter('rosa', 'reader');
  const operations = [
    '{ members { email } }',
    'mutation { addMember(name: "x", email: "x@example.org", role: ADMIN) { url } }',
    `mutation { createAccessLink(memberId: "${editor.id}") { url } }`,
    `mutation { setMemberRole(memberId: "${editor.id}", role: ADMIN) { role } }`,
    `mutation { setMemberActive(memberId: "${editor.id}", active: false) { active } }`,
  ];
  for (const operation of operations) {
    for (const cookie of ['', reader.cookie, editor.cookie]) {
      expect(code(await panel.ask(operation, cookie)), operation).toBe('FORBIDDEN');
    }
  }
  const { data } = await panel.ask('{ members { email role } }', admin);
  expect(data.members).toContainEqual({ email: 'emma@example.org', role: 'EDITOR' });
});

it('adds a member with a link that works once', async () => {
  const { cookie } = await panel.enter('alan', 'admin');
  const add =
    'mutation { addMember(name: "Eva", email: " Eva@Example.org ", role: EDITOR) { url } }';
  const { url } = (await panel.ask(add, cookie)).data.addMember;
  expect(url).toMatch(/^https:\/\/admin\.example\.org\/#\/clave\/[\w-]{43}$/);
  expect(code(await panel.ask(add, cookie))).toBe('ALREADY_EXISTS');

  const { rows } = await panel.database
    .selectFrom('member_link')
    .selectAll()
    .execute()
    .then((links) => ({ rows: JSON.stringify(links) }));
  expect(rows).not.toContain(url.split('/').at(-1));

  expect((await panel.choosePassword(url, 'too short')).json().code).toBe('PASSWORD_TOO_SHORT');
  expect((await panel.choosePassword(url)).statusCode).toBe(200);
  expect((await panel.choosePassword(url)).json().code).toBe('INVALID_TOKEN');
  expect((await panel.signIn('eva@example.org')).statusCode).toBe(200);
});

it('replaces a link, and closes the sessions when the password changes', async () => {
  const { cookie } = await panel.enter('joan', 'admin');
  const { id, email, cookie: old } = await panel.enter('iris', 'reader');
  const create = `mutation { createAccessLink(memberId: "${id}") { url } }`;
  const first = (await panel.ask(create, cookie)).data.createAccessLink.url;
  const second = (await panel.ask(create, cookie)).data.createAccessLink.url;
  expect((await panel.choosePassword(first)).statusCode).toBe(400);
  expect((await panel.choosePassword(second, 'another long password')).statusCode).toBe(200);
  expect(await panel.ask(VIEWER, old)).toEqual({ data: { viewer: null } });
  expect((await panel.signIn(email)).statusCode).toBe(401);
  expect((await panel.signIn(email, 'another long password')).statusCode).toBe(200);
});

it('changes a role at once, and closes the access of a member', async () => {
  const { cookie } = await panel.enter('lise', 'admin');
  const { id, email, cookie: theirs } = await panel.enter('hugo', 'reader');
  await panel.ask(`mutation { setMemberRole(memberId: "${id}", role: EDITOR) { role } }`, cookie);
  expect((await panel.ask(VIEWER, theirs)).data.viewer.role).toBe('EDITOR');

  const { url } = await panel.auth.createLink(id);
  await panel.ask(
    `mutation { setMemberActive(memberId: "${id}", active: false) { active } }`,
    cookie,
  );
  expect((await panel.ask(VIEWER, theirs)).data.viewer).toBeNull();
  expect((await panel.choosePassword(url)).statusCode).toBe(400);
  const [closed, wrong] = [
    await panel.signIn(email),
    await panel.signIn(email, 'not the password'),
  ];
  expect(closed.statusCode).toBe(401);
  expect(closed.json()).toEqual(wrong.json());
});

it('always keeps an administrator', async () => {
  const { id, cookie } = await panel.enter('only', 'admin');
  await panel.database
    .updateTable('member')
    .set({ active: false })
    .where('id', '!=', id)
    .where('role', '=', 'admin')
    .execute();
  const demote = `mutation { setMemberRole(memberId: "${id}", role: READER) { role } }`;
  const close = `mutation { setMemberActive(memberId: "${id}", active: false) { active } }`;
  expect(code(await panel.ask(demote, cookie))).toBe('LAST_ADMIN');
  expect(code(await panel.ask(close, cookie))).toBe('LAST_ADMIN');
  expect((await panel.ask(VIEWER, cookie)).data.viewer.role).toBe('ADMIN');
});

it('nobody can sign up, or use the routes that the panel does not need', async () => {
  const payload = { name: 'x', email: 'x@example.org', password: PASSWORD };
  for (const path of ['sign-up/email', 'update-user', 'request-password-reset']) {
    expect((await panel.post(`/auth/${path}`, payload)).statusCode, path).toBe(404);
  }
});

it('stops who tries many passwords', async () => {
  const from = { 'cf-connecting-ip': '198.51.100.7' };
  const attempts = [];
  for (let i = 0; i < 11; i++)
    attempts.push(await panel.signIn('ada@example.org', `guess ${i}`, from));
  expect(attempts.slice(0, 10).map(({ statusCode }) => statusCode)).toEqual(Array(10).fill(401));
  expect(attempts[10]?.statusCode).toBe(429);
  expect(Number(attempts[10]?.headers['retry-after'])).toBeGreaterThan(0);
});
