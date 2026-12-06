import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { ProductStatus } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service.js';
import { CartIdentityService } from '../cart/cart-identity.service.js';
import { ErrorCodes, type ErrorCode } from '../../common/exceptions/error-codes.js';
import type { AuthenticatedUser } from '../../common/types/authenticated-user.type.js';
import type { PricingInputLine } from '../pricing/pricing.types.js';
import type { CheckoutItemDto } from './dto/checkout-preview.dto.js';

export interface ResolvedCheckoutLines {
  /** productId + quantity pairs, duplicates merged downstream by PricingService. */
  lines: PricingInputLine[];
  /** Cart id when the order is placed from the cart (cleared after success). */
  cartId: string | null;
  /** Coupon attached to the cart; overridden by an explicit body.couponCode. */
  couponCode: string | null;
}

/**
 * Turns the checkout request into server-authoritative lines:
 * body.items present → express checkout (SKU-based, cart ignored);
 * body.items absent  → the caller's server-side cart is the source of truth.
 */
@Injectable()
export class CheckoutLineResolverService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cartIdentity: CartIdentityService,
  ) {}

  async resolve(
    items: CheckoutItemDto[] | undefined,
    user?: AuthenticatedUser,
    rawCartToken?: string,
    couponCode?: string,
  ): Promise<ResolvedCheckoutLines> {
    if (items?.length) return this.resolveExpress(items, couponCode);
    return this.resolveFromCart(user, rawCartToken, couponCode);
  }

  private async resolveExpress(
    items: CheckoutItemDto[],
    couponCode?: string,
  ): Promise<ResolvedCheckoutLines> {
    const skus = [...new Set(items.map((i) => i.sku.toUpperCase()))];
    const products = await this.prisma.product.findMany({
      where: { sku: { in: skus }, deletedAt: null },
      select: { id: true, sku: true, status: true, perOrderLimit: true },
    });
    const bySku = new Map(products.map((p) => [p.sku.toUpperCase(), p]));

    const lines: PricingInputLine[] = items.map((item) => {
      const product = bySku.get(item.sku.toUpperCase());
      if (!product) throw new NotFoundException(`Unknown product SKU ${item.sku}`);
      if (product.status !== ProductStatus.LIVE) {
        throw this.unavailable(`Product ${item.sku} is not available for purchase`);
      }
      if (product.perOrderLimit != null && item.quantity > product.perOrderLimit) {
        throw this.unavailable(`Maximum ${product.perOrderLimit} units of ${item.sku} per order`);
      }
      return { productId: product.id, quantity: item.quantity };
    });
    return { lines, cartId: null, couponCode: couponCode ?? null };
  }

  private async resolveFromCart(
    user: AuthenticatedUser | undefined,
    rawCartToken: string | undefined,
    couponCode: string | undefined,
  ): Promise<ResolvedCheckoutLines> {
    const resolved = await this.cartIdentity.resolve(user, rawCartToken);
    const items = await this.prisma.cartItem.findMany({
      where: { cartId: resolved.cartId, savedForLater: false },
      select: { productId: true, quantity: true },
    });
    if (items.length === 0) {
      throw this.unavailable('Cart is empty', ErrorCodes.CART_EMPTY);
    }
    // Live-stock/status validation happens centrally in PricingService + reserve().
    if (typeof couponCode === 'string' && couponCode !== '') {
      return { lines: items, cartId: resolved.cartId, couponCode };
    }
    const cart = await this.prisma.cart.findUnique({
      where: { id: resolved.cartId },
      select: { coupon: { select: { code: true } } },
    });
    return { lines: items, cartId: resolved.cartId, couponCode: cart?.coupon?.code ?? null };
  }

  private unavailable(message: string, code: ErrorCode = ErrorCodes.CART_ITEM_UNAVAILABLE): BadRequestException {
    return new BadRequestException({ code, message });
  }
}
