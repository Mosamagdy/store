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

  describe('session epoch', () => {
    function withRedis(redis: {
      get: jest.Mock;
      set?: jest.Mock;
      incr?: jest.Mock;
      expire?: jest.Mock;
    }) {
      const prisma = { user: { findUnique: jest.fn() } } as unknown as PrismaService;
      const config = {
        get: (key: string) => (key === 'auth.accessTtl' ? 900 : ''),
      } as unknown as ConfigService;
      const cache = new UserStatusCacheService(config, prisma);
      (cache as { redis: typeof redis }).redis = redis;
      return cache;
    }

    it('invalidateAccessTokens bumps epoch with access TTL + 60 EX', async () => {
      const incr = jest.fn().mockResolvedValue(2);
      const expire = jest.fn().mockResolvedValue(1);
      const cache = withRedis({ get: jest.fn(), incr, expire });
      await cache.invalidateAccessTokens('user-1');
      expect(incr).toHaveBeenCalledWith('user:sessionEpoch:user-1');
      expect(expire).toHaveBeenCalledWith('user:sessionEpoch:user-1', 960);
    });

    it('bumpSessionEpoch returns incremented value', async () => {
      const incr = jest.fn().mockResolvedValue(3);
      const expire = jest.fn().mockResolvedValue(1);
      const cache = withRedis({ get: jest.fn(), incr, expire });
      await expect(cache.bumpSessionEpoch('user-1')).resolves.toBe(3);
    });

    it('getSessionEpoch returns 0 when key is absent', async () => {
      const get = jest.fn().mockResolvedValue(null);
      const cache = withRedis({ get });
      await expect(cache.getSessionEpoch('user-1')).resolves.toBe(0);
    });

    it('getSessionEpoch parses stored value', async () => {
      const get = jest.fn().mockResolvedValue('5');
      const cache = withRedis({ get });
      await expect(cache.getSessionEpoch('user-1')).resolves.toBe(5);
    });

    it('matchesSessionEpoch rejects epoch mismatch when key exists', async () => {
      const get = jest.fn().mockResolvedValue('2');
      const cache = withRedis({ get });
      await expect(cache.matchesSessionEpoch('user-1', 1)).resolves.toBe(false);
      await expect(cache.matchesSessionEpoch('user-1', 2)).resolves.toBe(true);
    });

    it('matchesSessionEpoch allows any epoch when key is absent', async () => {
      const get = jest.fn().mockResolvedValue(null);
      const cache = withRedis({ get });
      await expect(cache.matchesSessionEpoch('user-1', 0)).resolves.toBe(true);
      await expect(cache.matchesSessionEpoch('user-1')).resolves.toBe(true);
    });

    it('matchesSessionEpoch rejects missing sev on token when epoch was bumped', async () => {
      const get = jest.fn().mockResolvedValue('1');
      const cache = withRedis({ get });
      await expect(cache.matchesSessionEpoch('user-1')).resolves.toBe(false);
    });
  });
});