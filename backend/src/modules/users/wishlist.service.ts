import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import { ProductPricingResolver } from '../products/product-pricing.resolver.js';
import {
  PRODUCT_PUBLIC_INCLUDE,
  toPublicProduct,
  type ProductPublicRow,
} from '../products/mappers/product-public.mapper.js';
import { localized } from '../../common/utils/i18n.util.js';
import type { Lang } from '../../common/utils/i18n.util.js';
import type { AuthenticatedUser } from '../../common/types/authenticated-user.type.js';

/** Saved products. Listing reuses the public product shape (live price included). */
@Injectable()
export class WishlistService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pricing: ProductPricingResolver,
  ) {}

  async list(user: AuthenticatedUser, lang: Lang) {
    const rows = await this.prisma.wishlistItem.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: 'desc' },
      include: { product: { include: PRODUCT_PUBLIC_INCLUDE } },
    });
    const products = rows.map((r) => r.product as ProductPublicRow);
    const prices = await this.pricing.attach(products, new Date());
    return rows.map((r) => ({
      addedAt: r.createdAt,
      product: toPublicProduct(r.product as ProductPublicRow, prices.get(r.productId), lang),
    }));
  }

  async add(user: AuthenticatedUser, productId: string) {
    const product = await this.prisma.product.findFirst({
      where: { id: productId, status: 'LIVE', deletedAt: null },
      select: { id: true },
    });
    if (!product) throw new NotFoundException('Product not found');
    const existing = await this.prisma.wishlistItem.findUnique({
      where: { userId_productId: { userId: user.id, productId } },
      select: { productId: true },
    });
    if (existing) throw new ConflictException('Product is already in the wishlist');
    await this.prisma.wishlistItem.create({ data: { userId: user.id, productId } });
    return { userId: user.id, productId, saved: true };
  }

  async remove(user: AuthenticatedUser, productId: string) {
    const deleted = await this.prisma.wishlistItem.deleteMany({
      where: { userId: user.id, productId },
    });
    if (deleted.count === 0) throw new NotFoundException('Item is not in the wishlist');
    return { userId: user.id, productId, removed: true };
  }

  /** Compact listing for mobile chips (id + localized name only). */
  async summary(user: AuthenticatedUser, lang: Lang) {
    const rows = await this.prisma.wishlistItem.findMany({
      where: { userId: user.id },
      include: { product: { select: { id: true, nameEn: true, nameAr: true, slug: true, status: true } } },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((r) => ({
      productId: r.product.id,
      slug: r.product.slug,
      name: localized(r.product, lang),
      stillLive: r.product.status === 'LIVE',
    }));
  }
}
