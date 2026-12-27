import type { Database } from '@histograph/db';
import type { Role } from '@histograph/domain';
import { APIError, betterAuth } from 'better-auth';
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';

export interface AuthOptions {
  database: Database;
  /** Signs the cookies. Changing it closes every session. */
  secret: string;
  /** Where the panel is, without a path. Only its pages can use a session. */
  panelUrl: string;
}

/** Someone who has signed in. */
export interface Viewer {
  id: string;
  name: string;
  email: string;
  role: Role;
}

export const PASSWORD_LENGTH = { min: 12, max: 128 };
const LINK_DAYS = 3;
const DAY = 24 * 60 * 60;

/** Sessions with a cookie, and passwords. Nobody can sign up: an administrator adds each member. */
export function createAuth({ database, secret, panelUrl }: AuthOptions) {
  if (secret.length < 32) throw new Error('AUTH_SECRET needs at least 32 characters');

  const auth = betterAuth({
    appName: 'Histograph',
    baseURL: panelUrl,
    basePath: '/auth',
    secret,
    database: { db: database, type: 'postgres', transaction: true },
    advanced: {
      cookiePrefix: 'histograph',
      database: { generateId: 'uuid' },
      // Cloudflare writes it, so a visitor cannot forge it.
      ipAddress: { ipAddressHeaders: ['cf-connecting-ip'] },
    },
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      minPasswordLength: PASSWORD_LENGTH.min,
      maxPasswordLength: PASSWORD_LENGTH.max,
      revokeSessionsOnPasswordReset: true,
    },
    rateLimit: {
      enabled: true,
      window: 60,
      max: 60,
      customRules: {
        '/sign-in/email': { window: 60, max: 10 },
        '/reset-password': { window: 60, max: 10 },
      },
    },
    user: {
      modelName: 'member',
      fields: { emailVerified: 'email_verified', createdAt: 'created_at', updatedAt: 'updated_at' },
      additionalFields: {
        role: { type: ['reader', 'editor', 'admin'], required: true, input: false },
        active: { type: 'boolean', required: true, input: false },
      },
    },
    session: {
      modelName: 'member_session',
      expiresIn: 7 * DAY,
      updateAge: DAY,
      fields: {
        userId: 'member_id',
        expiresAt: 'expires_at',
        ipAddress: 'ip_address',
        userAgent: 'user_agent',
        createdAt: 'created_at',
        updatedAt: 'updated_at',
      },
    },
    account: {
      modelName: 'member_credential',
      fields: {
        userId: 'member_id',
        accountId: 'account_id',
        providerId: 'provider_id',
        password: 'password_hash',
        accessToken: 'access_token',
        refreshToken: 'refresh_token',
        idToken: 'id_token',
        accessTokenExpiresAt: 'access_token_expires_at',
        refreshTokenExpiresAt: 'refresh_token_expires_at',
        createdAt: 'created_at',
        updatedAt: 'updated_at',
      },
    },
    verification: {
      modelName: 'member_link',
      storeIdentifier: 'hashed',
      fields: { expiresAt: 'expires_at', createdAt: 'created_at', updatedAt: 'updated_at' },
    },
    databaseHooks: {
      session: {
        create: {
          // The answer is the one for a wrong password.
          before: async ({ userId }) => {
            const member = await database
              .selectFrom('member')
              .select('active')
              .where('id', '=', userId)
              .executeTakeFirst();
            if (!member?.active) {
              throw new APIError('UNAUTHORIZED', {
                code: 'INVALID_EMAIL_OR_PASSWORD',
                message: 'Invalid email or password',
              });
            }
          },
        },
      },
    },
  });

  const origin = new URL(panelUrl).origin;
  return {
    handler: auth.handler,
    origin,

    /**
     * Who is asking. Only the panel can act for a member: a request with their cookie from
     * another site is one from a stranger.
     */
    async viewer(request: FastifyRequest): Promise<Viewer | null> {
      const { cookie } = request.headers;
      const fromPanel = request.method === 'POST' && request.headers.origin === origin;
      if (!cookie || !fromPanel) return null;
      const session = await auth.api.getSession({ headers: new Headers({ cookie }) });
      if (!session?.user.active) return null;
      const { id, name, email, role } = session.user;
      return { id, name, email, role: role as Role };
    },

    /** An address where a member chooses a password. It works once, and replaces earlier ones. */
    async createLink(memberId: string): Promise<{ url: string; expiresAt: Date }> {
      const { internalAdapter } = await auth.$context;
      await database.deleteFrom('member_link').where('value', '=', memberId).execute();
      const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
      const expiresAt = new Date(Date.now() + LINK_DAYS * DAY * 1000);
      // The name that Better Auth gives to the links for a forgotten password.
      await internalAdapter.createVerificationValue({
        identifier: `reset-password:${token}`,
        value: memberId,
        expiresAt,
      });
      // After the #, which browsers do not send, so that it stays out of the logs.
      return { url: new URL(`/#/clave/${token}`, panelUrl).href, expiresAt };
    },
  };
}
export type Auth = ReturnType<typeof createAuth>;

/** What the panel uses. Better Auth has many more routes, which stay closed. */
const ROUTES = ['/sign-in/email', '/sign-out', '/change-password', '/reset-password'];

export const authRoutes: FastifyPluginAsync<{ auth: Auth }> = async (app, { auth }) => {
  for (const path of ROUTES) {
    app.post(`/auth${path}`, async (request, reply) => {
      if (request.headers.origin !== auth.origin) {
        return reply.code(403).send({ code: 'INVALID_ORIGIN', message: 'Only for the panel' });
      }
      const headers = new Headers();
      for (const name of ['cookie', 'origin', 'user-agent', 'cf-connecting-ip'] as const) {
        const value = request.headers[name];
        if (typeof value === 'string') headers.set(name, value);
      }
      headers.set('content-type', 'application/json');
      const response = await auth.handler(
        new Request(new URL(`/auth${path}`, auth.origin), {
          method: 'POST',
          headers,
          body: JSON.stringify(request.body ?? {}),
        }),
      );
      reply.code(response.status).header('cache-control', 'no-store');
      for (const cookie of response.headers.getSetCookie()) reply.header('set-cookie', cookie);
      const retry = response.headers.get('x-retry-after');
      if (retry) reply.header('retry-after', retry);
      return reply.type('application/json').send(await response.text());
    });
  }
};
