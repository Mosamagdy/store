import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import { CreateReviewDto } from './dto/create-review.dto.js';
import crypto from 'crypto';

@Injectable()
export class ReviewsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(productId?: string, limit = 20) {
    const where: Record<string, unknown> = {
      isPublished: true,
      product: { deletedAt: null },
    };

    if (productId) {
      const isUuid =
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
          productId,
        );
      const product = await this.prisma.product.findFirst({
        where: {
          deletedAt: null,
          ...(isUuid ? { id: productId } : { slug: productId }),
        },
        select: { id: true },
      });
      if (product) {
        where.productId = product.id;
      }
    }

    const reviews = await this.prisma.review.findMany({
      where,
      include: {
        user: { select: { name: true } },
        product: { select: { id: true, nameAr: true, nameEn: true, slug: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: Math.min(limit, 50),
    });

    return reviews.map((r) => ({
      id: r.id,
      productId: r.productId,
      productName: r.product?.nameAr || r.product?.nameEn,
      productSlug: r.product?.slug,
      rating: r.rating,
      comment: r.comment,
      authorName: r.user?.name || 'عميل معتمد',
      authorCity: null as string | null,
      isVerifiedPurchase: false,
      createdAt: r.createdAt.toISOString(),
    }));
  }

  async create(
    dto: CreateReviewDto,
    authUser?: { id: string; email: string; name?: string },
  ) {
    const isUuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        dto.productId,
      );
    const product = await this.prisma.product.findFirst({
      where: {
        deletedAt: null,
        ...(isUuid ? { id: dto.productId } : { slug: dto.productId }),
      },
      select: { id: true },
    });

    if (!product) {
      throw new NotFoundException('Product not found');
    }

    const userId = await this.resolveReviewerUserId(dto, authUser);
    const verified = await this.hasPurchased(userId, product.id);

    const review = await this.prisma.review.upsert({
      where: {
        productId_userId: {
          productId: product.id,
          userId,
        },
      },
      update: {
        rating: dto.rating,
        comment: dto.comment?.trim(),
        isPublished: true,
      },
      create: {
        productId: product.id,
        userId,
        rating: dto.rating,
        comment: dto.comment?.trim(),
        isPublished: true,
      },
      include: {
        user: { select: { name: true } },
      },
    });

    const aggregates = await this.prisma.review.aggregate({
      where: { productId: product.id, isPublished: true },
      _avg: { rating: true },
      _count: { rating: true },
    });

    await this.prisma.product.update({
      where: { id: product.id },
      data: {
        ratingAvg: Number((aggregates._avg.rating || dto.rating).toFixed(1)),
        ratingCount: aggregates._count.rating || 1,
      },
    });

    return {
      id: review.id,
      productId: review.productId,
      rating: review.rating,
      comment: review.comment,
      authorName: review.user?.name || dto.name || 'عميل إكسير',
      isVerifiedPurchase: verified,
      createdAt: review.createdAt.toISOString(),
      message: 'تم إضافة تقييمك بنجاح! شكراً لمشاركتك رأيك.',
    };
  }

  /**
   * Never bind an unauthenticated review to an existing non-guest account (QA-0056).
   */
  private async resolveReviewerUserId(
    dto: CreateReviewDto,
    authUser?: { id: string; email: string; name?: string },
  ): Promise<string> {
    if (authUser?.id) return authUser.id;

    const email = dto.email?.trim().toLowerCase();
    if (email) {
      const existing = await this.prisma.user.findUnique({
        where: { email },
        select: { id: true, isGuest: true },
      });
      if (existing && !existing.isGuest) {
        throw new UnauthorizedException(
          'Sign in to submit a review for this email',
        );
      }
      if (existing?.isGuest) return existing.id;

      const created = await this.prisma.user.create({
        data: {
          email,
          name: dto.name?.trim() || 'عميل إكسير',
          passwordHash: `guest-review:${crypto.randomUUID()}`,
          role: 'CUSTOMER',
          isGuest: true,
        },
      });
      return created.id;
    }

    const created = await this.prisma.user.create({
      data: {
        email: `guest.${crypto.randomUUID().slice(0, 12)}@exir.store`,
        name: dto.name?.trim() || 'عميل إكسير',
        passwordHash: `guest-review:${crypto.randomUUID()}`,
        role: 'CUSTOMER',
        isGuest: true,
      },
    });
    return created.id;
  }

  private async hasPurchased(userId: string, productId: string): Promise<boolean> {
    const hit = await this.prisma.orderItem.findFirst({
      where: {
        productId,
        order: {
          userId,
          status: { in: ['DELIVERED', 'SHIPPING', 'PREPARING'] },
        },
      },
      select: { id: true },
    });
    return Boolean(hit);
  }
}
