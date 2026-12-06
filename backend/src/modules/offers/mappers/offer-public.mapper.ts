import { OfferType, Prisma } from '@prisma/client';
import type { Lang } from '../../../common/utils/i18n.util.js';

type OfferWithRules = Prisma.OfferGetPayload<{
  include: {
    rules: {
      include: {
        requiredProduct: { select: { id: true; slug: true; nameEn: true; nameAr: true } };
        giftProduct: { select: { id: true; slug: true; nameEn: true; nameAr: true } };
      };
    };
  };
}>;

export interface PublicOfferRule {
  requiredProduct: { id: string; slug: string; name: string } | null;
  requiredQuantity: number;
  giftProduct: { id: string; slug: string; name: string } | null;
  giftQuantity: number;
  bundlePriceCents: number | null;
}

export interface PublicOffer {
  id: string;
  name: string;
  type: OfferType;
  startsAt: Date;
  endsAt: Date | null;
  priority: number;
  rules: PublicOfferRule[];
}

const pickName = (p: { nameEn: string; nameAr: string } | null, lang: Lang): string =>
  p ? (lang === 'ar' ? p.nameAr : p.nameEn) : '';

/** Maps a DB offer to the public payload, localising product names. */
export function toPublicOffer(offer: OfferWithRules, lang: Lang): PublicOffer {
  return {
    id: offer.id,
    name: offer.name,
    type: offer.type,
    startsAt: offer.startsAt,
    endsAt: offer.endsAt,
    priority: offer.priority,
    rules: offer.rules.map((r) => ({
      requiredProduct: r.requiredProduct
        ? { id: r.requiredProduct.id, slug: r.requiredProduct.slug, name: pickName(r.requiredProduct, lang) }
        : null,
      requiredQuantity: r.requiredQuantity,
      giftProduct: r.giftProduct
        ? { id: r.giftProduct.id, slug: r.giftProduct.slug, name: pickName(r.giftProduct, lang) }
        : null,
      giftQuantity: r.giftQuantity,
      bundlePriceCents: r.bundlePriceCents,
    })),
  };
}
