import { BadRequestException, Injectable, UnauthorizedException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import { TokenService } from '../auth/token.service.js';
import { UserStatusCacheService } from '../auth/user-status-cache.service.js';
import { verifyPassword } from '../../common/utils/hash.util.js';
import { normalizePhoneEg } from '../../common/utils/phone.util.js';
import type { AuthenticatedUser } from '../../common/types/authenticated-user.type.js';
import type { UpdateProfileDto } from './dto/update-profile.dto.js';
import type { ChangePasswordDto } from './dto/change-password.dto.js';

const PUBLIC_USER_SELECT = {
  id: true, email: true, name: true, phone: true, role: true, createdAt: true,
} as const;

/** Customer self-service: profile, password, order summary, sessions. */
@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tokens: TokenService,
    private readonly userStatus: UserStatusCacheService,
  ) {}

  async me(user: AuthenticatedUser) {
    const row = await this.prisma.user.findUnique({
      where: { id: user.id },
      select: PUBLIC_USER_SELECT,
    });
    if (!row) throw new UnauthorizedException();
    return row;
  }

  async updateProfile(user: AuthenticatedUser, dto: UpdateProfileDto) {
    const phone = dto.phone !== undefined ? normalizePhoneEg(dto.phone) : undefined;
    if (dto.phone !== undefined && !phone) {
      throw new BadRequestException('Phone number is not a valid Egyptian mobile');
    }
    return this.prisma.user.update({
      where: { id: user.id },
      data: { name: dto.name, phone },
      select: PUBLIC_USER_SELECT,
    });
  }

  /** Verifying the current password first makes a stolen access token less powerful. */
  async changePassword(user: AuthenticatedUser, dto: ChangePasswordDto) {
    const row = await this.prisma.user.findUnique({
      where: { id: user.id },
      select: { passwordHash: true },
    });
    if (!row || !(await verifyPassword(row.passwordHash, dto.currentPassword))) {
      throw new UnauthorizedException('Current password is incorrect');
    }
    await this.tokens.setPassword(user.id, dto.newPassword);
    // Rotating the password must also rotate the session graph. Refresh tokens
    // minted before this call were authorised by the old secret, so a token
    // stolen earlier would keep yielding access tokens after the owner "fixed"
    // the breach. Every session is revoked and the client must log in again.
    await this.tokens.revokeAllForUser(user.id);
    await this.userStatus.invalidateAccessTokens(user.id);
    await this.userStatus.bust(user.id);
    return { updated: true };
  }

  /** Lightweight account summary for the account home screen. */
  async summary(user: AuthenticatedUser) {
    const [orders, activeOrders, spentAgg, wishlist] = await Promise.all([
      this.prisma.order.count({ where: { userId: user.id } }),
      this.prisma.order.count({
        where: { userId: user.id, status: { in: ['AWAITING_PAYMENT', 'PREPARING', 'SHIPPING'] } },
      }),
      this.prisma.order.aggregate({
        where: { userId: user.id, status: 'DELIVERED' },
        _sum: { totalCents: true },
      }),
      this.prisma.wishlistItem.count({ where: { userId: user.id } }),
    ]);
    return {
      totalOrders: orders,
      activeOrders,
      deliveredSpendCents: spentAgg._sum.totalCents ?? 0,
      wishlistCount: wishlist,
    };
  }

  listSessions(user: AuthenticatedUser) {
    return this.prisma.authToken.findMany({
      where: { userId: user.id, type: 'REFRESH', revokedAt: null },
      orderBy: { createdAt: 'desc' },
      select: { id: true, createdAt: true, expiresAt: true },
    });
  }

  async logoutAllSessions(user: AuthenticatedUser) {
    await this.tokens.revokeAllForUser(user.id);
    await this.userStatus.invalidateAccessTokens(user.id);
    return { revoked: true };
  }
}
