import {
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Role, UserStatus } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service.js';
import { hashPassword, verifyPassword } from '../../common/utils/hash.util.js';
import { TokenService, type AuthTokens, type TokenUser } from './token.service.js';
import { UserStatusCacheService } from './user-status-cache.service.js';
import type { RegisterDto } from './dto/register.dto.js';
import type { LoginDto } from './dto/login.dto.js';
import type { ClaimAccountDto } from './dto/claim-account.dto.js';

export interface AuthResult {
  user: TokenUser;
  tokens: AuthTokens;
}

export interface SessionInfo {
  id: string;
  createdAt: Date;
  expiresAt: Date;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tokens: TokenService,
    private readonly config: ConfigService,
    private readonly userStatus: UserStatusCacheService,
  ) {}

  async register(dto: RegisterDto): Promise<AuthResult> {
    const email = dto.email.toLowerCase();
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) throw new ConflictException('An account with this email already exists');

    const user = await this.prisma.user.create({
      data: {
        email,
        name: dto.name ?? null,
        passwordHash: await hashPassword(dto.password),
        role: Role.CUSTOMER,
        status: UserStatus.ACTIVE,
      },
    });
    return this.issueForUser(user);
  }

  async login(dto: LoginDto): Promise<AuthResult> {
    const user = await this.prisma.user.findUnique({ where: { email: dto.email.toLowerCase() } });
    // Same generic message for unknown email and bad password (no user enumeration).
    if (!user || user.isGuest || !(await verifyPassword(user.passwordHash, dto.password))) {
      throw new UnauthorizedException('Invalid email or password');
    }
    if (user.status !== UserStatus.ACTIVE) {
      throw new UnauthorizedException('Account is disabled');
    }
    return this.issueForUser(user);
  }

  async refresh(refreshToken: string): Promise<AuthResult> {
    const { user, tokens } = await this.tokens.rotateRefreshToken(refreshToken);
    return { user, tokens };
  }

  async logout(refreshToken: string): Promise<void> {
    await this.tokens.revokeRefreshToken(refreshToken);
  }

  async listSessions(userId: string): Promise<SessionInfo[]> {
    const rows = await this.prisma.authToken.findMany({
      where: { userId, type: 'REFRESH', revokedAt: null },
      orderBy: { createdAt: 'desc' },
      select: { id: true, createdAt: true, expiresAt: true },
    });
    return rows;
  }

  async logoutAll(userId: string): Promise<void> {
    await this.tokens.revokeAllForUser(userId);
    await this.userStatus.invalidateAccessTokens(userId);
  }

  /** Always returns ok; reset token is only echoed in non-production for local QA. */
  async forgotPassword(email: string): Promise<{ ok: true; resetToken?: string }> {
    const user = await this.prisma.user.findFirst({
      where: {
        email: email.toLowerCase(),
        isGuest: false,
        status: UserStatus.ACTIVE,
      },
      select: { id: true },
    });
    let resetToken: string | undefined;
    if (user) {
      resetToken = await this.tokens.createPasswordResetToken(user.id);
    }
    const isProd = this.config.get<boolean>('app.isProd') === true;
    if (!isProd && resetToken) {
      return { ok: true, resetToken };
    }
    return { ok: true };
  }

  async resetPassword(token: string, newPassword: string): Promise<{ ok: true }> {
    const userId = await this.tokens.consumePasswordResetToken(token);
    await this.tokens.setPassword(userId, newPassword);
    await this.tokens.revokeAllForUser(userId);
    await this.userStatus.invalidateAccessTokens(userId);
    await this.userStatus.bust(userId);
    return { ok: true };
  }

  /**
   * A guest who ordered claims an account: create a real user, link the order,
   * consume the one-time token, and sign the caller in. The claim email must match
   * the order's guest email to prevent account-taking via leaked tokens.
   */
  async claimAccount(dto: ClaimAccountDto): Promise<AuthResult> {
    const peek = await this.tokens.peekClaimToken(dto.claimToken);
    if (!peek) throw new UnauthorizedException('Invalid or expired claim token');

    const order = await this.prisma.order.findUnique({ where: { id: peek.orderId } });
    if (!order) throw new UnauthorizedException('Claim token no longer valid');

    const email = dto.email.toLowerCase();
    if (order.guestEmail && order.guestEmail.toLowerCase() !== email) {
      throw new UnauthorizedException('Email does not match the order');
    }

    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) throw new ConflictException('An account with this email already exists');

    const user = await this.prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          email,
          passwordHash: await hashPassword(dto.password),
          phone: order.guestPhone,
          role: Role.CUSTOMER,
          status: UserStatus.ACTIVE,
        },
      });
      await tx.order.update({
        where: { id: order.id },
        data: { userId: created.id, isGuest: false },
      });
      // Attach the new user to the claim token and consume it.
      await tx.authToken.updateMany({
        where: { orderId: order.id, type: 'CLAIM' },
        data: { revokedAt: new Date(), userId: created.id },
      });
      return created;
    });

    return this.issueForUser(user);
  }

  private async issueForUser(
    user: { id: string; email: string; role: Role; isGuest: boolean },
  ): Promise<AuthResult> {
    const tokenUser: TokenUser = {
      id: user.id,
      email: user.email,
      role: user.role,
      isGuest: user.isGuest,
    };
    const refreshToken = await this.tokens.issueRefreshToken(user.id);
    const accessToken = await this.tokens.signAccessToken(tokenUser);
    return {
      user: tokenUser,
      tokens: {
        accessToken,
        refreshToken,
        expiresIn: this.tokens.accessTtlSeconds,
      },
    };
  }
}
