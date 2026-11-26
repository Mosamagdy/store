import { UnauthorizedException } from '@nestjs/common';
import { TokenType } from '@prisma/client';
import { TokenService } from './token.service.js';
import { sha256Hex } from '../../common/utils/hash.util.js';

describe('TokenService password reset', () => {
  function setup() {
    const authToken = {
      updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      create: jest.fn().mockResolvedValue({ id: 'tok-1' }),
      findUnique: jest.fn(),
      update: jest.fn().mockResolvedValue(undefined),
    };
    const prisma = { authToken };
    const jwt = { sign: jest.fn() };
    const config = { get: jest.fn() };
    const userStatus = { getSessionEpoch: jest.fn().mockResolvedValue(0) };
    const service = new TokenService(jwt as never, config as never, prisma as never, userStatus as never);
    return { service, authToken };
  }

  it('issues a reset token and revokes any prior unrevoked PASSWORD_RESET row', async () => {
    const { service, authToken } = setup();

    const raw = await service.createPasswordResetToken('user-1');

    expect(authToken.updateMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', type: TokenType.PASSWORD_RESET, revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
    expect(authToken.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: 'user-1',
        type: TokenType.PASSWORD_RESET,
        tokenHash: sha256Hex(raw),
        expiresAt: expect.any(Date),
      }),
    });
    expect(raw.length).toBeGreaterThanOrEqual(16);
  });

  it('consumes a valid reset token once then rejects reuse', async () => {
    const { service, authToken } = setup();
    const raw = 'reset-token-raw-value-ok';
    const future = new Date(Date.now() + 60_000);
    authToken.findUnique.mockResolvedValueOnce({
      id: 'row-1',
      type: TokenType.PASSWORD_RESET,
      revokedAt: null,
      expiresAt: future,
      userId: 'user-42',
    });
    authToken.findUnique.mockResolvedValueOnce({
      id: 'row-1',
      type: TokenType.PASSWORD_RESET,
      revokedAt: new Date(),
      expiresAt: future,
      userId: 'user-42',
    });

    await expect(service.consumePasswordResetToken(raw)).resolves.toBe('user-42');
    expect(authToken.update).toHaveBeenCalledWith({
      where: { id: 'row-1' },
      data: { revokedAt: expect.any(Date) },
    });

    await expect(service.consumePasswordResetToken(raw)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });
});