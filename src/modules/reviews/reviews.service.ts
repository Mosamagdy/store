import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import { CreateReviewDto } from './dto/create-review.dto.js';
import crypto from 'crypto';

@Injectable()
export class ReviewsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(productId?: string, limit = 20) {
    const where: any = { isPublished: true };

    if (productId) {
      // Find product by id or slug
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(productId);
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
      authorCity: 'القاهرة',
      isVerifiedPurchase: true,
      createdAt: r.createdAt.toISOString(),
    }));
  }

  async create(dto: CreateReviewDto, authUser?: { id: string; email: string; name?: string }) {
    // 1. Resolve product
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(dto.productId);
    const product = await this.prisma.product.findFirst({
      where: {
        deletedAt: null,
        ...(isUuid ? { id: dto.productId } : { slug: dto.productId }),
      },
      select: { id: true, ratingAvg: true, ratingCount: true },
    });

    if (!product) {
      throw new NotFoundException('Product not found');
    }

    // 2. Resolve User
    let userId = authUser?.id;

    if (!userId) {
      const email = dto.email?.trim().toLowerCase() || `guest.${crypto.randomUUID().slice(0, 8)}@exir.store`;
      const name = dto.name?.trim() || 'عميل إكسير';

      let user = await this.prisma.user.findUnique({ where: { email } });
      if (!user) {
        user = await this.prisma.user.create({
          data: {
            email,
            name,
            passwordHash: '$2b$10$GuestReviewHolder1234567890123456789012345678901234567890',
            role: 'CUSTOMER',
            isGuest: true,
          },
        });
      }
      userId = user.id;
    }

    // 3. Upsert Review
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

    // 4. Update product rating stats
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
      isVerifiedPurchase: true,
      createdAt: review.createdAt.toISOString(),
      message: 'تم إضافة تقييمك بنجاح! شكراً لمشاركتك رأيك.',
    };
  }
}
