import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import { randomToken, sha256Hex } from '../../common/utils/hash.util.js';
import type { AuthenticatedUser } from '../../common/types/authenticated-user.type.js';

/** How long an abandoned guest cart is kept before the purge job removes it. */
const GUEST_CART_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export interface ResolvedCart {
  cartId: string;
  userId: string | null;
  /**
   * Raw guest token, returned ONLY when this call created the guest cart.
   * The client stores it and sends it back as X-Cart-Token on every cart call.
   */
  issuedToken?: string;
}

/**
 * Single place that decides WHICH cart row an incoming request owns:
 * - authenticated  -> the user's one cart (created lazily)
 * - guest          -> cart looked up by sha256(X-Cart-Token) (created + token issued)
 * Services never guess cart identity themselves.
 */
@Injectable()
export class CartIdentityService {
  constructor(private readonly prisma: PrismaService) {}

  async resolve(user?: AuthenticatedUser, rawToken?: string): Promise<ResolvedCart> {
    if (user && !user.isGuest) return this.forUser(user.id);
    return this.forGuest(rawToken);
  }

  private async forUser(userId: string): Promise<ResolvedCart> {
    // userId is not @unique (guest carts carry null), so find-then-create.
    const existing = await this.prisma.cart.findFirst({ where: { userId }, select: { id: true } });
    if (existing) return { cartId: existing.id, userId };
    const created = await this.prisma.cart.create({ data: { userId }, select: { id: true } });
    return { cartId: created.id, userId };
  }

  private async forGuest(rawToken?: string): Promise<ResolvedCart> {
    if (!rawToken) {
      // First-ever guest cart call: issue a fresh token (returned once, raw).
      const token = randomToken(24);
      const created = await this.prisma.cart.create({
        data: {
          tokenHash: sha256Hex(token),
          expiresAt: new Date(Date.now() + GUEST_CART_TTL_MS),
        },
        select: { id: true },
      });
      return { cartId: created.id, userId: null, issuedToken: token };
    }

    const tokenHash = sha256Hex(rawToken);
    const existing = await this.prisma.cart.findUnique({
      where: { tokenHash },
      select: { id: true },
    });
    if (existing) {
      // Slide the expiry on activity.
      await this.prisma.cart.update({
        where: { id: existing.id },
        data: { expiresAt: new Date(Date.now() + GUEST_CART_TTL_MS) },
      });
      return { cartId: existing.id, userId: null };
    }

    // Unknown but well-formed token (client lost state / purge ran): rebind as a new cart.
    const created = await this.prisma.cart.create({
      data: { tokenHash, expiresAt: new Date(Date.now() + GUEST_CART_TTL_MS) },
      select: { id: true },
    });
    return { cartId: created.id, userId: null };
  }
}
