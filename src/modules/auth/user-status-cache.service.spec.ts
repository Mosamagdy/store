import type { ConfigService } from '@nestjs/config';
import type { PrismaService } from '../../prisma/prisma.service.js';
import { UserStatusCacheService } from './user-status-cache.service.js';

describe('UserStatusCacheService', () => {
  it('returns false when user is blocked', async () => {
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({ status: 'BLOCKED' }),
      },
    } as unknown as PrismaService;
    const config = { get: () => '' } as unknown as ConfigService;
    const cache = new UserStatusCacheService(config, prisma);
    await expect(cache.isActive('user-1')).resolves.toBe(false);
  });

  describe('access token min iat', () => {
    function withRedis(redis: { get: jest.Mock; set: jest.Mock }) {
      const prisma = { user: { findUnique: jest.fn() } } as unknown as PrismaService;
      const config = {
        get: (key: string) => (key === 'auth.accessTtl' ? 900 : ''),
      } as unknown as ConfigService;
      const cache = new UserStatusCacheService(config, prisma);
      (cache as { redis: typeof redis }).redis = redis;
      return cache;
    }

    it('invalidateAccessTokens sets min iat with access TTL + 60 EX', async () => {
      const set = jest.fn().mockResolvedValue('OK');
      const cache = withRedis({ get: jest.fn(), set });
      const before = Math.floor(Date.now() / 1000);
      await cache.invalidateAccessTokens('user-1');
      expect(set).toHaveBeenCalledWith(
        'user:accessMinIat:user-1',
        expect.stringMatching(/^\d+$/),
        'EX',
        960,
      );
      const stored = Number(set.mock.calls[0][1]);
      expect(stored).toBeGreaterThanOrEqual(before);
    });

    it('isAccessTokenStillValid rejects tokens below min iat', async () => {
      const minIat = 1_700_000_000;
      const get = jest.fn().mockResolvedValue(String(minIat));
      const cache = withRedis({ get, set: jest.fn() });
      await expect(cache.isAccessTokenStillValid('user-1', minIat - 1)).resolves.toBe(false);
      await expect(cache.isAccessTokenStillValid('user-1', minIat)).resolves.toBe(false);
      await expect(cache.isAccessTokenStillValid('user-1', minIat + 1)).resolves.toBe(true);
    });

    it('isAccessTokenStillValid rejects when iat is missing but key exists', async () => {
      const get = jest.fn().mockResolvedValue('1700000000');
      const cache = withRedis({ get, set: jest.fn() });
      await expect(cache.isAccessTokenStillValid('user-1')).resolves.toBe(false);
    });

    it('isAccessTokenStillValid allows any iat when key is absent', async () => {
      const get = jest.fn().mockResolvedValue(null);
      const cache = withRedis({ get, set: jest.fn() });
      await expect(cache.isAccessTokenStillValid('user-1', 1)).resolves.toBe(true);
    });
  });
});