import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service.js';
import { sha256Hex } from '../../common/utils/hash.util.js';
import { PricingService } from '../pricing/pricing.service.js';
import { CouponsService } from '../coupons/coupons.service.js';
import { computeIsFirstOrder } from '../coupons/first-order.util.js';
import { CartIdentityService, type ResolvedCart } from './cart-identity.service.js';
import { InsufficientStockException } from '../../common/exceptions/insufficient-stock.exception.js';
import type { AuthenticatedUser } from '../../common/types/authenticated-user.type.js';
import type { PricingResult } from '../pricing/pricing.types.js';
import type { CreateCartItemDto } from './dto/create-cart-item.dto.js';
import type { UpdateCartItemDto } from './dto/update-cart-item.dto.js';

const CART_ITEM_INCLUDE = {
  product: {
    select: {
      id: true, slug: true, sku: true, nameEn: true, nameAr: true,
      basePriceCents: true, availableStock: true, status: true, perOrderLimit: true,
      images: { where: { isPrimary: true }, select: { url: true }, take: 1 },
    },
  },
} satisfies Prisma.CartItemInclude;

type CartItemRow = Prisma.CartItemGetPayload<{ include: typeof CART_ITEM_INCLUDE }>;

export interface CartView {
  cartId: string;
  /** Raw guest token, present only when this request created the guest cart. */
  cartToken?: string;
  items: CartItemRow[];
  savedItems: CartItemRow[];
  couponCode: string | null;
  pricing: PricingResult;
}

/**
 * Cart state holder ONLY. It persists productId/quantity/coupon and renders
 * prices by delegating to PricingService — it never computes money itself and
 * never mutates stock (reservation happens at checkout).
 */
@Injectable()
export class CartService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly identity: CartIdentityService,
    private readonly pricing: PricingService,
    private readonly coupons: CouponsService,
  ) {}

  async getCart(user?: AuthenticatedUser, rawToken?: string): Promise<CartView> {
    const resolved = await this.identity.resolve(user, rawToken);
    return this.render(resolved);
  }

  async addItem(dto: CreateCartItemDto, user?: AuthenticatedUser, rawToken?: string): Promise<CartView> {
    const resolved = await this.identity.resolve(user, rawToken);
    const quantity = dto.quantity ?? 1;
    const product = await this.assertAddable(resolved.cartId, dto.productId, quantity);

    const existing = await this.prisma.cartItem.findUnique({
      where: { cartId_productId: { cartId: resolved.cartId, productId: product.id } },
      select: { id: true, quantity: true },
    });
    const nextQty = (existing?.quantity ?? 0) + quantity;
    this.assertQuantityAllowed(product, nextQty);

    if (existing) {
      await this.prisma.cartItem.update({
        where: { id: existing.id },
        data: { quantity: nextQty, savedForLater: false },
      });
    } else {
      await this.prisma.cartItem.create({
        data: { cartId: resolved.cartId, productId: product.id, quantity: nextQty },
      });
    }
    return this.render(resolved);
  }

  async updateItem(itemId: string, dto: UpdateCartItemDto, user?: AuthenticatedUser, rawToken?: string): Promise<CartView> {
    const resolved = await this.identity.resolve(user, rawToken);
    const item = await this.prisma.cartItem.findFirst({
      where: { id: itemId, cartId: resolved.cartId },
      include: { product: { select: { id: true, nameEn: true, availableStock: true, perOrderLimit: true } } },
    });
    if (!item) throw new NotFoundException('Cart item not found');

    if (dto.quantity != null) {
      this.assertQuantityAllowed(item.product, dto.quantity);
      await this.prisma.cartItem.update({
        where: { id: itemId },
        data: { quantity: dto.quantity, ...(dto.savedForLater != null ? { savedForLater: dto.savedForLater } : {}) },
      });
    } else if (dto.savedForLater != null) {
      await this.prisma.cartItem.update({ where: { id: itemId }, data: { savedForLater: dto.savedForLater } });
    }
    return this.render(resolved);
  }

  async removeItem(itemId: string, user?: AuthenticatedUser, rawToken?: string): Promise<CartView> {
    const resolved = await this.identity.resolve(user, rawToken);
    const deleted = await this.prisma.cartItem.deleteMany({
      where: { id: itemId, cartId: resolved.cartId },
    });
    if (deleted.count === 0) throw new NotFoundException('Cart item not found');
    return this.render(resolved);
  }

  /** Validates the coupon against current cart contents, then persists it. */
  async applyCoupon(code: string, user?: AuthenticatedUser, rawToken?: string): Promise<CartView> {
    const resolved = await this.identity.resolve(user, rawToken);
    const cart = await this.loadCart(resolved.cartId);
    const active = cart.items.filter((i) => !i.savedForLater);
    const lines = active.map((i) => ({ productId: i.productId, quantity: i.quantity }));
    const base = await this.pricing.calculate(lines, { userId: resolved.userId ?? undefined }, undefined);
    const categoryIds = await this.categoryIdsFor(active.map((i) => i.productId));
    const productDiscountedSubtotal = Math.max(0, base.subtotalCents - base.productDiscountCents - base.offerDiscountCents);

    const isFirstOrder = resolved.userId
      ? await computeIsFirstOrder(this.prisma, { userId: resolved.userId })
      : undefined;
    await this.coupons.validate(code, {
      eligibleSubtotalCents: productDiscountedSubtotal,
      productIds: lines.map((l) => l.productId),
      categoryIds,
      userId: resolved.userId,
      isFirstOrder,
      now: new Date(),
    });

    const coupon = await this.prisma.coupon.findUnique({
      where: { code: code.trim().toUpperCase() },
      select: { id: true },
    });
    if (!coupon) throw new NotFoundException('Coupon not found');
    await this.prisma.cart.update({ where: { id: resolved.cartId }, data: { couponId: coupon.id } });
    return this.render(resolved);
  }

  async removeCoupon(user?: AuthenticatedUser, rawToken?: string): Promise<CartView> {
    const resolved = await this.identity.resolve(user, rawToken);
    await this.prisma.cart.update({ where: { id: resolved.cartId }, data: { couponId: null } });
    return this.render(resolved);
  }

  /**
   * Login-time merge: fold the guest cart (X-Cart-Token) into the user's cart.
   * Quantities add up (capped at stock); the guest cart is deleted afterwards.
   * Requires an authenticated user — guests have nothing to merge INTO.
   */
  async merge(user: AuthenticatedUser | undefined, rawToken?: string): Promise<CartView> {
    if (!user || user.isGuest) throw new BadRequestException('Merge requires an authenticated user');
    if (!rawToken) throw new BadRequestException('X-Cart-Token header is required to merge');

    const guestHash = this.hashToken(rawToken);
    const guestCart = await this.prisma.cart.findUnique({
      where: { tokenHash: guestHash },
      include: { items: true },
    });
    const target = await this.identity.resolve(user);
    if (!guestCart || guestCart.userId != null) {
      return this.render(target); // nothing to merge (no guest cart / not a guest cart)
    }

    await this.prisma.$transaction(async (tx) => {
      for (const gItem of guestCart.items) {
        const product = await tx.product.findFirst({
          where: { id: gItem.productId, deletedAt: null },
          select: { id: true, availableStock: true },
        });
        if (!product) continue;
        const existing = await tx.cartItem.findUnique({
          where: { cartId_productId: { cartId: target.cartId, productId: gItem.productId } },
          select: { id: true, quantity: true },
        });
        const nextQty = Math.min(
          (existing?.quantity ?? 0) + gItem.quantity,
          Math.max(product.availableStock, 1),
        );
        if (existing) {
          await tx.cartItem.update({ where: { id: existing.id }, data: { quantity: nextQty } });
        } else {
          await tx.cartItem.create({
            data: { cartId: target.cartId, productId: gItem.productId, quantity: nextQty, savedForLater: gItem.savedForLater },
          });
        }
      }
      // Carry the guest coupon over only if the user cart has none.
      if (guestCart.couponId) {
        const current = await tx.cart.findUnique({ where: { id: target.cartId }, select: { couponId: true } });
        if (!current?.couponId) {
          await tx.cart.update({ where: { id: target.cartId }, data: { couponId: guestCart.couponId } });
        }
      }
      await tx.cart.delete({ where: { id: guestCart.id } });
    });

    return this.render(target);
  }

  async clear(user?: AuthenticatedUser, rawToken?: string): Promise<CartView> {
    const resolved = await this.identity.resolve(user, rawToken);
    await this.prisma.cartItem.deleteMany({ where: { cartId: resolved.cartId } });
    await this.prisma.cart.update({ where: { id: resolved.cartId }, data: { couponId: null } });
    return this.render(resolved);
  }

  /** Checkout reads the authoritative cart through this narrow view. */
  async loadCartItems(cartId: string): Promise<CartItemRow[]> {
    return this.prisma.cartItem.findMany({
      where: { cartId, savedForLater: false },
      include: CART_ITEM_INCLUDE,
    });
  }

  /**
   * Empty an already-checked-out cart inside the caller's order transaction,
   * so cart-clearing commits atomically with the order. Saved-for-later rows
   * and the cart itself survive; only active lines + coupon are released.
   */
  async clearCheckedOutLines(tx: Prisma.TransactionClient, cartId: string): Promise<void> {
    await tx.cartItem.deleteMany({ where: { cartId, savedForLater: false } });
    await tx.cart.update({ where: { id: cartId }, data: { couponId: null } });
  }

  // ────────────────────────────── internals ──────────────────────────────

  /** Render persisted cart + server-side pricing. Client totals are never read. */
  private async render(resolved: ResolvedCart): Promise<CartView> {
    const cart = await this.loadCart(resolved.cartId);
    const active = cart.items.filter((i) => !i.savedForLater);
    const lines = active.map((i) => ({ productId: i.productId, quantity: i.quantity }));
    const pricing = await this.pricing.calculate(lines, {
      userId: resolved.userId ?? undefined,
      couponCode: cart.coupon?.code ?? null,
    });
    const view: CartView = {
      cartId: resolved.cartId,
      items: cart.items.filter((i) => !i.savedForLater),
      savedItems: cart.items.filter((i) => i.savedForLater),
      couponCode: cart.coupon?.code ?? null,
      pricing,
    };
    if (resolved.issuedToken) view.cartToken = resolved.issuedToken;
    return view;
  }

  private async loadCart(cartId: string) {
    const cart = await this.prisma.cart.findUnique({
      where: { id: cartId },
      include: {
        items: { include: CART_ITEM_INCLUDE },
        coupon: { select: { code: true } },
      },
    });
    if (!cart) throw new NotFoundException('Cart not found');
    return cart;
  }

  private async assertAddable(cartId: string, productId: string, quantity: number) {
    const product = await this.prisma.product.findFirst({
      where: { id: productId, deletedAt: null },
      select: {
        id: true, nameEn: true, status: true, availableStock: true, perOrderLimit: true,
      },
    });
    if (!product) throw new NotFoundException('Product not found');
    if (product.status !== 'LIVE') throw new BadRequestException('Product is not available');
    this.assertQuantityAllowed(product, quantity);
    return product;
  }

  /**
   * Cart is display state, not a reservation — but we still refuse quantities
   * beyond current available stock / per-order limit so users are not misled.
   */
  private assertQuantityAllowed(
    product: { nameEn: string; availableStock: number; perOrderLimit: number | null },
    quantity: number,
  ): void {
    if (product.perOrderLimit != null && quantity > product.perOrderLimit) {
      throw new BadRequestException(
        `Limit ${product.perOrderLimit} per order for "${product.nameEn}"`,
      );
    }
    if (quantity > product.availableStock) {
      throw new InsufficientStockException(product.nameEn, quantity, product.availableStock);
    }
  }

  private async categoryIdsFor(productIds: string[]): Promise<string[]> {
    if (productIds.length === 0) return [];
    const rows = await this.prisma.product.findMany({
      where: { id: { in: productIds }, deletedAt: null },
      select: { categoryId: true },
    });
    return [...new Set(rows.map((r) => r.categoryId))];
  }

  /** Kept in sync with CartIdentityService guest lookup. */
  private hashToken(rawToken: string): string {
    return sha256Hex(rawToken);
  }
}
