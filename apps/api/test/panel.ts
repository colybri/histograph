import { createDatabase, type Database, migrate } from '@histograph/db';
import { startPostgis } from '@histograph/db/testing';
import type { Role } from '@histograph/domain';
import { buildApp } from '../src/app.ts';
import { createAuth } from '../src/auth.ts';
import { addMember } from '../src/members.ts';

export const PANEL = 'https://admin.example.org';
export const PASSWORD = 'correct horse battery';

export const testAuth = (database: Database) =>
  createAuth({ database, panelUrl: PANEL, secret: 'only-for-the-tests-0123456789abcdef' });

/** The code of the first error in an answer. */
export const code = (answer: { errors?: { extensions: { code: string } }[] }) =>
  answer.errors?.[0]?.extensions.code;

/** The API with a database of its own, as the panel uses it. */
export async function startPanel() {
  const container = await startPostgis();
  const database = createDatabase(container.getConnectionUri());
  await migrate(database);
  const auth = testAuth(database);
  const app = await buildApp({ database, auth, version: 'test', persistedQueries: {} });

  let visitors = 0;
  const post = (path: string, payload: object, headers: Record<string, string> = {}) =>
    app.inject({
      method: 'POST',
      url: path,
      payload,
      headers: {
        origin: PANEL,
        // One for each request, or the limit of attempts would count them together.
        'cf-connecting-ip': `203.0.113.${++visitors % 250}`,
        ...headers,
      },
    });
  const choosePassword = (url: string, newPassword = PASSWORD) =>
    post('/auth/reset-password', { token: url.split('/').at(-1), newPassword });
  const signIn = (email: string, password = PASSWORD, headers = {}) =>
    post('/auth/sign-in/email', { email, password }, headers);

  return {
    database,
    auth,
    app,
    post,
    choosePassword,
    signIn,
    /** Adds a member and returns their cookie. */
    async enter(name: string, role: Role) {
      const email = `${name}@example.org`;
      const { id } = await addMember(database, { name, email, role });
      await choosePassword((await auth.createLink(id)).url);
      const { cookies } = await signIn(email);
      const cookie = cookies
        .map(({ name, value }) => `${name}=${encodeURIComponent(value)}`)
        .join('; ');
      return { id, email, cookie };
    },
    ask: async (query: string, cookie = '', headers = {}, variables = {}) =>
      (await post('/graphql', { query, variables }, { cookie, ...headers })).json(),
    async close() {
      await app.close();
      await database.destroy();
      await container.stop();
    },
  };
}
export type Panel = Awaited<ReturnType<typeof startPanel>>;
