import { UserStatus } from '@prisma/client';
import { ErrorCodes } from '../src/common/exceptions/error-codes.js';
import { closeTestApp, createTestApp, loginToken, type TestApp } from './setup/test-app.js';
import { prepareDatabase } from './setup/db.js';
import { TEST_PASSWORD, createUser, uniqueEmail } from './setup/factories/user.factory.js';

/**
 * Authentication over HTTP: registration, login, refresh rotation and what the
 * API is allowed to say. Covers required scenarios 1 (no token, no access),
 * 3 (payload validation), 13 (no secrets in responses).
 */
describe('auth (e2e)', () => {
  let ctx: TestApp;

  beforeAll(async () => {
    ctx = await createTestApp();
    await prepareDatabase(ctx.prisma);
  }, 120_000);

  afterAll(async () => {
    await closeTestApp(ctx);
  });

  const register = (body: Record<string, unknown>) =>
    ctx.http.post(`${ctx.prefix}/auth/register`).send(body);

  describe('registration', () => {
    it('creates a customer and returns tokens, without leaking credentials', async () => {
      const email = uniqueEmail('register');
      const response = await register({ email, password: TEST_PASSWORD, name: 'New Customer' }).expect(201);

      expect(response.body.data.user).toMatchObject({ email, role: 'CUSTOMER' });
      expect(response.body.data.tokens.accessToken).toEqual(expect.any(String));
      expect(response.body.data.tokens.refreshToken).toEqual(expect.any(String));

      const serialized = JSON.stringify(response.body);
      expect(serialized).not.toContain('passwordHash');
      expect(serialized).not.toContain(TEST_PASSWORD);
    });

    it('rejects a weak password with a stable validation code', async () => {
      const response = await register({ email: uniqueEmail('weak'), password: '123' }).expect(400);
      expect(response.body.error.code).toBe(ErrorCodes.VALIDATION_FAILED);
      expect(response.body.error.details).toBeInstanceOf(Array);
    });

    it('rejects an unknown field, so a role cannot be smuggled in', async () => {
      const response = await register({
        email: uniqueEmail('escalate'),
        password: TEST_PASSWORD,
        role: 'ADMIN',
      }).expect(400);
      expect(response.body.error.code).toBe(ErrorCodes.VALIDATION_FAILED);
    });

    it('rejects a malformed email', async () => {
      await register({ email: 'not-an-email', password: TEST_PASSWORD }).expect(400);
    });

    it('refuses a second account on an existing email', async () => {
      const email = uniqueEmail('dupe');
      await register({ email, password: TEST_PASSWORD }).expect(201);
      const response = await register({ email, password: TEST_PASSWORD }).expect(409);
      expect(response.body.error.code).toBe(ErrorCodes.CONFLICT);
    });
  });

  describe('login', () => {
    it('issues an access token for correct credentials', async () => {
      const { user, password } = await createUser(ctx.prisma);
      const token = await loginToken(ctx, user.email, password);
      expect(token.split('.')).toHaveLength(3);
    });

    it('answers the same way to a bad password and an unknown address', async () => {
      const { user } = await createUser(ctx.prisma);

      const wrongPassword = await ctx.http
        .post(`${ctx.prefix}/auth/login`)
        .send({ email: user.email, password: 'Wrong-Password-123!' })
        .expect(401);
      const unknownEmail = await ctx.http
        .post(`${ctx.prefix}/auth/login`)
        .send({ email: uniqueEmail('ghost'), password: TEST_PASSWORD })
        .expect(401);

      // Same message and code for both: no user enumeration.
      expect(wrongPassword.body).toEqual(unknownEmail.body);
      expect(wrongPassword.body.error.code).toBe(ErrorCodes.UNAUTHORIZED);
    });

    it('refuses a blocked account', async () => {
      const { user, password } = await createUser(ctx.prisma);
      await ctx.prisma.user.update({ where: { id: user.id }, data: { status: UserStatus.BLOCKED } });

      const response = await ctx.http
        .post(`${ctx.prefix}/auth/login`)
        .send({ email: user.email, password })
        .expect(401);
      expect(response.body.error.message).toBe('Account is disabled');
    });

    it('never logs a guest account in', async () => {
      const { user } = await createUser(ctx.prisma, { isGuest: true });
      await ctx.http
        .post(`${ctx.prefix}/auth/login`)
        .send({ email: user.email, password: TEST_PASSWORD })
        .expect(401);
    });
  });

  describe('protected routes', () => {
    it('denies /me without a token', async () => {
      const response = await ctx.http.get(`${ctx.prefix}/me`).expect(401);
      expect(response.body.error.code).toBe(ErrorCodes.UNAUTHORIZED);
    });

    it('denies /me with a forged token', async () => {
      await ctx.http.get(`${ctx.prefix}/me`).set('Authorization', 'Bearer not.a.jwt').expect(401);
    });

    it('returns the profile for the token owner, and no password field', async () => {
      const { user, password } = await createUser(ctx.prisma);
      const token = await loginToken(ctx, user.email, password);

      const response = await ctx.http.get(`${ctx.prefix}/me`).set('Authorization', `Bearer ${token}`).expect(200);
      expect(response.body.data.email).toBe(user.email);
      expect(JSON.stringify(response.body)).not.toContain('passwordHash');
    });
  });

  describe('refresh rotation', () => {
    it('rotates the refresh token and invalidates the one it replaced', async () => {
      const email = uniqueEmail('rotate');
      const created = await register({ email, password: TEST_PASSWORD }).expect(201);
      const first: string = created.body.data.tokens.refreshToken;

      const rotated = await ctx.http.post(`${ctx.prefix}/auth/refresh`).send({ refreshToken: first }).expect(200);
      const second: string = rotated.body.data.tokens.refreshToken;
      expect(second).not.toBe(first);

      // Replaying the consumed token is treated as theft, not as a success.
      const reuse = await ctx.http
        .post(`${ctx.prefix}/auth/refresh`)
        .send({ refreshToken: first })
        .expect(401);
      expect(reuse.body.error.message).toBe('Refresh token reuse detected');

      // The whole family is revoked, so the successor no longer works either.
      await ctx.http.post(`${ctx.prefix}/auth/refresh`).send({ refreshToken: second }).expect(401);
    });

    it('rejects a token that was never issued', async () => {
      await ctx.http.post(`${ctx.prefix}/auth/refresh`).send({ refreshToken: 'garbage' }).expect(401);
    });
  });
});
