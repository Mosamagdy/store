import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Prisma, TokenType, type Role } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../../prisma/prisma.service.js';
import { hashPassword, randomToken, sha256Hex } from '../../common/utils/hash.util.js';
import type { JwtPayload } from './strategies/jwt.strategy.js';
import { UserStatusCacheService } from './user-status-cache.service.js';

export interface TokenUser {
  id: string;
  email: string;
  role: Role;
  isGuest: boolean;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

/**
 * Owns all token mechanics: short-lived JWT access tokens and opaque, hashed,
 * rotatable refresh tokens with family-based reuse detection. Also issues and
 * verifies one-time claim tokens for guest orders.
 */
@Injectable()
export class TokenService {
  private readonly accessTtl: number;
  private readonly refreshTtlMs: number;

  constructor(
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
    private readonly userStatus: UserStatusCacheService,
  ) {
    // Hard floor kept here as well: jsonwebtoken reads a string `expiresIn` as
    // milliseconds, so a mis-coerced TTL would mint access tokens that are
    // already expired when they leave the process (see config/configuration.ts).
    const ttl = Number(this.config.get<number>('auth.accessTtl'));
    this.accessTtl = Number.isFinite(ttl) && ttl >= 1 ? Math.trunc(ttl) : 900;
    const days = Number(this.config.get<number>('auth.refreshTtlDays'));
    this.refreshTtlMs = (Number.isFinite(days) && days >= 1 ? days : 30) * 24 * 60 * 60 * 1000;
  }

  /** Public TTL so callers can report the same expiry as the signed token. */
  get accessTtlSeconds(): number {
    return this.accessTtl;
  }

  async signAccessToken(user: TokenUser): Promise<string> {
    const payload: JwtPayload = {
      sub: user.id,
      email: user.email,
      role: user.role,
      isGuest: user.isGuest,
      sev: await this.userStatus.getSessionEpoch(user.id),
    };
    return this.jwt.sign(payload, {
      secret: this.config.get<string>('auth.accessSecret'),
      expiresIn: this.accessTtl,
    });
  }

  /** Issue a refresh token within an optional family (rotation reuses the family). */
  async issueRefreshToken(userId: string, familyId?: string): Promise<string> {
    const raw = randomToken(48);
    const tokenHash = sha256Hex(raw);
    await this.prisma.authToken.create({
      data: {
        userId,
        type: TokenType.REFRESH,
        tokenHash,
        familyId: familyId ?? randomUUID(),
        expiresAt: new Date(Date.now() + this.refreshTtlMs),
      },
    });
    return raw;
  }

  /**
   * Validate + rotate a refresh token. Reuse of an already-revoked token revokes
   * the entire family (possible theft), then fails.
   */
  async rotateRefreshToken(raw: string): Promise<{ user: TokenUser; tokens: AuthTokens }> {
    const tokenHash = sha256Hex(raw);
    const stored = await this.prisma.authToken.findUnique({
      where: { tokenHash },
      include: { user: true },
    });

    if (!stored || stored.type !== TokenType.REFRESH) {
      throw new UnauthorizedException('Invalid refresh token');
    }
    // A refresh token must always resolve to a user (CLAIM tokens never reach here).
    if (!stored.userId || !stored.user) {
      throw new UnauthorizedException('Invalid refresh token');
    }
    if (stored.revokedAt) {
      // Reuse detected: revoke the whole family.
      if (stored.familyId) {
        await this.prisma.authToken.updateMany({
          where: { familyId: stored.familyId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }
      throw new UnauthorizedException('Refresh token reuse detected');
    }
    if (stored.expiresAt < new Date()) {
      throw new UnauthorizedException('Refresh token expired');
    }
    if (stored.user.status !== 'ACTIVE') {
      throw new UnauthorizedException('Account is not active');
    }

    const user: TokenUser = {
      id: stored.userId,
      email: stored.user.email,
      role: stored.user.role,
      isGuest: stored.user.isGuest,
    };

    // Mark used, then mint a successor in the same family.
    const successor = randomToken(48);
    await this.prisma.$transaction([
      this.prisma.authToken.update({
        where: { id: stored.id },
        data: { revokedAt: new Date(), replacedBy: sha256Hex(successor) },
      }),
      this.prisma.authToken.create({
        data: {
          userId: user.id,
          type: TokenType.REFRESH,
          tokenHash: sha256Hex(successor),
          familyId: stored.familyId,
          expiresAt: new Date(Date.now() + this.refreshTtlMs),
        },
      }),
    ]);

    return {
      user,
      tokens: {
        accessToken: await this.signAccessToken(user),
        refreshToken: successor,
        expiresIn: this.accessTtl,
      },
    };
  }

  async revokeRefreshToken(raw: string): Promise<void> {
    const tokenHash = sha256Hex(raw);
    await this.prisma.authToken.updateMany({
      where: { tokenHash, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  async revokeAllForUser(userId: string): Promise<void> {
    await this.prisma.authToken.updateMany({
      where: { userId, type: TokenType.REFRESH, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  /** Create a one-time claim token for a guest order. Returns the raw token once. */
  async createClaimToken(
    orderId: string,
    guestEmail: string,
    tx?: Prisma.TransactionClient,
  ): Promise<{ token: string; tokenId: string }> {
    const raw = randomToken(48);
    const client = tx ?? this.prisma;
    const created = await client.authToken.create({
      data: {
        type: TokenType.CLAIM,
        tokenHash: sha256Hex(raw),
        orderId,
        meta: { email: guestEmail },
        expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      },
      select: { id: true },
    });
    return { token: raw, tokenId: created.id };
  }

  /** Verify a claim token without consuming it. */
  async peekClaimToken(raw: string): Promise<{ orderId: string; email: string } | null> {
    const stored = await this.prisma.authToken.findUnique({
      where: { tokenHash: sha256Hex(raw) },
    });
    if (
      !stored ||
      stored.type !== TokenType.CLAIM ||
      stored.revokedAt ||
      stored.expiresAt < new Date() ||
      !stored.orderId
    ) {
      return null;
    }
    const email =
      typeof stored.meta === 'object' && stored.meta !== null && 'email' in stored.meta
        ? String((stored.meta as { email?: unknown }).email ?? '')
        : '';
    return { orderId: stored.orderId, email };
  }

  async consumeClaimToken(raw: string): Promise<void> {
    await this.prisma.authToken.updateMany({
      where: { tokenHash: sha256Hex(raw), revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  /** Issue a one-time password-reset token (prior unrevoked resets for the user are cleared). */
  async createPasswordResetToken(userId: string): Promise<string> {
    await this.prisma.authToken.updateMany({
      where: { userId, type: TokenType.PASSWORD_RESET, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    const raw = randomToken(48);
    await this.prisma.authToken.create({
      data: {
        userId,
        type: TokenType.PASSWORD_RESET,
        tokenHash: sha256Hex(raw),
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      },
    });
    return raw;
  }

  /** Validate and consume a password-reset token; returns the user id once. */
  async consumePasswordResetToken(raw: string): Promise<string> {
    const stored = await this.prisma.authToken.findUnique({
      where: { tokenHash: sha256Hex(raw) },
    });
    if (
      !stored ||
      stored.type !== TokenType.PASSWORD_RESET ||
      stored.revokedAt ||
      stored.expiresAt < new Date() ||
      !stored.userId
    ) {
      throw new UnauthorizedException('Invalid or expired reset token');
    }
    await this.prisma.authToken.update({
      where: { id: stored.id },
      data: { revokedAt: new Date() },
    });
    return stored.userId;
  }

  /** Persist a password hash for a (guest) user upgrading their account. */
  async setPassword(userId: string, plain: string): Promise<void> {
    await this.prisma.user.update({
      where: { id: userId },
      data: { passwordHash: await hashPassword(plain) },
    });
  }
}
