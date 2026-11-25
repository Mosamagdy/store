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
});