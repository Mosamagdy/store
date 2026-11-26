import { UnauthorizedException } from '@nestjs/common';
import { hashPassword } from '../../common/utils/hash.util.js';
import { UsersService } from './users.service.js';

describe('UsersService.changePassword (QA-0077)', () => {
  async function setup(currentPlain = 'old-pass') {
    const passwordHash = await hashPassword(currentPlain);
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({ passwordHash }),
      },
    };
    const tokens = {
      setPassword: jest.fn().mockResolvedValue(undefined),
      revokeAllForUser: jest.fn().mockResolvedValue(undefined),
    };
    const userStatus = {
      bust: jest.fn().mockResolvedValue(undefined),
      invalidateAccessTokens: jest.fn().mockResolvedValue(undefined),
    };
    const service = new UsersService(
      prisma as never,
      tokens as never,
      userStatus as never,
    );
    return { service, tokens, userStatus };
  }

  it('revokes every refresh token after a successful password change', async () => {
    const { service, tokens, userStatus } = await setup('old-pass');

    await expect(
      service.changePassword(
        { id: 'user-1' } as never,
        { currentPassword: 'old-pass', newPassword: 'new-pass-ok' },
      ),
    ).resolves.toEqual({ updated: true });

    expect(tokens.setPassword).toHaveBeenCalledWith('user-1', 'new-pass-ok');
    expect(tokens.revokeAllForUser).toHaveBeenCalledWith('user-1');
    expect(userStatus.invalidateAccessTokens).toHaveBeenCalledWith('user-1');
    expect(userStatus.bust).toHaveBeenCalledWith('user-1');
  });

  it('does not revoke sessions when the current password is wrong', async () => {
    const { service, tokens } = await setup('old-pass');

    await expect(
      service.changePassword(
        { id: 'user-1' } as never,
        { currentPassword: 'wrong', newPassword: 'new-pass-ok' },
      ),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    expect(tokens.revokeAllForUser).not.toHaveBeenCalled();
    expect(tokens.setPassword).not.toHaveBeenCalled();
  });
});
