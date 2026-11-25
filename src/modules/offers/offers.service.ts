import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { OfferType, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import type { Lang } from '../../common/utils/i18n.util.js';
import type { CreateOfferDto } from './dto/create-offer.dto.js';
import type { UpdateOfferDto } from './dto/update-offer.dto.js';
import type { OfferItemDto } from './dto/offer-item.dto.js';
import { toPublicOffer, type PublicOffer } from './mappers/offer-public.mapper.js';

const OFFER_INCLUDE = {
  rules: {
    include: {
      requiredProduct: { select: { id: true, slug: true, nameEn: true, nameAr: true } },
      giftProduct: { select: { id: true, slug: true, nameEn: true, nameAr: true } },
    },
  },
} satisfies Prisma.OfferInclude;

/**
 * Offer campaign management + public listings. Evaluation against a cart
 * lives in OfferEvaluatorService (used by PricingService); this service
 * never computes prices itself.
 */
@Injectable()
export class OffersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async listPublic(lang: Lang, now: Date = new Date()): Promise<PublicOffer[]> {
    const rows = await this.prisma.offer.findMany({
      where: {
        isActive: true,
        startsAt: { lte: now },
        OR: [{ endsAt: null }, { endsAt: { gte: now } }],
      },
      include: OFFER_INCLUDE,
      orderBy: [{ priority: 'desc' }, { startsAt: 'desc' }],
    });
    return rows.map((o) => toPublicOffer(o, lang));
  }

  async getPublic(id: string, lang: Lang): Promise<PublicOffer> {
    const offer = await this.prisma.offer.findUnique({ where: { id }, include: OFFER_INCLUDE });
    if (!offer || !offer.isActive) throw new NotFoundException('Offer not found');
    return toPublicOffer(offer, lang);
  }

  listAdmin() {
    return this.prisma.offer.findMany({
      include: OFFER_INCLUDE,
      orderBy: [{ priority: 'desc' }, { createdAt: 'desc' }],
    });
  }

  async create(dto: CreateOfferDto, adminId: string) {
    this.validateItems(dto.type, dto.items);
    const created = await this.prisma.offer.create({
      data: {
        name: dto.name,
        type: dto.type,
        startsAt: new Date(dto.startsAt),
        endsAt: dto.endsAt ? new Date(dto.endsAt) : null,
        isActive: dto.isActive ?? true,
        priority: dto.priority ?? 0,
        maxUses: dto.maxUses ?? null,
        rules: { create: dto.items.map((i) => this.toRuleData(dto.type, i)) },
      },
      include: OFFER_INCLUDE,
    });
    await this.audit.log({ entity: 'Offer', entityId: created.id, action: 'CREATE', after: dto, userId: adminId });
    return created;
  }

  async update(id: string, dto: UpdateOfferDto, adminId: string) {
    const existing = await this.prisma.offer.findUnique({ where: { id }, select: { id: true, type: true } });
    if (!existing) throw new NotFoundException('Offer not found');
    const type = dto.type ?? existing.type;
    if (dto.items) this.validateItems(type, dto.items);

    await this.prisma.$transaction(async (tx) => {
      await tx.offer.update({
        where: { id },
        data: {
          name: dto.name,
          type: dto.type,
          startsAt: dto.startsAt ? new Date(dto.startsAt) : undefined,
          endsAt: dto.endsAt ? new Date(dto.endsAt) : undefined,
          isActive: dto.isActive,
          priority: dto.priority,
          maxUses: dto.maxUses,
        },
      });
      if (dto.items) {
        await tx.offerRule.deleteMany({ where: { offerId: id } });
        await tx.offerRule.createMany({
          data: dto.items.map((i) => ({
            offerId: id,
            requiredProductId: i.requiredProductId ?? null,
            requiredQuantity: i.requiredQuantity ?? 1,
            giftProductId: type === OfferType.GIFT ? (i.giftProductId ?? null) : null,
            giftQuantity: i.giftQuantity ?? 1,
            bundlePriceCents: type === OfferType.BUNDLE_PRICE ? (i.bundlePriceCents ?? null) : null,
          })),
        });
      }
    });
    await this.audit.log({ entity: 'Offer', entityId: id, action: 'UPDATE', before: existing, after: dto, userId: adminId });
    return this.prisma.offer.findUnique({ where: { id }, include: OFFER_INCLUDE });
  }

  async deactivate(id: string, adminId: string) {
    const exists = await this.prisma.offer.findUnique({ where: { id }, select: { id: true } });
    if (!exists) throw new NotFoundException('Offer not found');
    await this.prisma.offer.update({ where: { id }, data: { isActive: false } });
    await this.audit.log({ entity: 'Offer', entityId: id, action: 'DEACTIVATE', userId: adminId });
    return { id, isActive: false };
  }

  /** Type-specific rule requirements, enforced before touching the DB. */
  private validateItems(type: OfferType, items: OfferItemDto[]): void {
    if (items.length === 0) throw new BadRequestException('An offer needs at least one rule');
    for (const item of items) {
      if (type === OfferType.GIFT && !item.giftProductId) {
        throw new BadRequestException('GIFT offers require a giftProductId on every rule');
      }
      if (type === OfferType.BUNDLE_PRICE && item.bundlePriceCents == null) {
        throw new BadRequestException('BUNDLE_PRICE offers require bundlePriceCents on every rule');
      }
    }
  }

  private toRuleData(type: OfferType, item: OfferItemDto): Prisma.OfferRuleCreateWithoutOfferInput {
    return {
      requiredProduct: item.requiredProductId ? { connect: { id: item.requiredProductId } } : undefined,
      requiredQuantity: item.requiredQuantity ?? 1,
      giftProduct: type === OfferType.GIFT && item.giftProductId ? { connect: { id: item.giftProductId } } : undefined,
      giftQuantity: item.giftQuantity ?? 1,
      bundlePriceCents: type === OfferType.BUNDLE_PRICE ? (item.bundlePriceCents ?? null) : null,
    };
  }
}
