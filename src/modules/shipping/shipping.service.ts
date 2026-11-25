import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { SettingKeys } from '../settings/settings.keys.js';

export interface ZonePublic {
  code: string;
  nameAr: string;
  nameEn: string;
  shippingCostCents: number;
  freeOverCents: number | null;
  etaMinDays: number;
  etaMaxDays: number;
}

export interface ShippingResolution {
  shippingCents: number;
  zone: ZonePublic | null;
  freeBecauseSubtotal: boolean;
}

@Injectable()
export class ShippingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
  ) {}

  async listActiveZones(lang: 'ar' | 'en' = 'en'): Promise<ZonePublic[]> {
    const zones = await this.prisma.shippingZone.findMany({
      where: { isActive: true },
      orderBy: lang === 'ar' ? [{ nameAr: 'asc' }] : [{ nameEn: 'asc' }],
    });
    return zones.map((z) => this.toPublic(z));
  }

  /**
   * Resolve shipping cost for a governorate. Free when the post-discount subtotal
   * clears the zone threshold or the global free-shipping setting.
   */
  async resolve(
    governorateCode: string | null | undefined,
    subtotalAfterDiscountCents: number,
    tx?: Prisma.TransactionClient,
  ): Promise<ShippingResolution> {
    if (!governorateCode) {
      return { shippingCents: 0, zone: null, freeBecauseSubtotal: false };
    }
    const zone = await this.activeZone(tx ?? this.prisma, governorateCode);

    const globalThreshold = await this.settings.number(
      SettingKeys.FREE_SHIPPING_THRESHOLD_CENTS,
    );
    const threshold = zone.freeOverCents ?? globalThreshold;
    const freeBySubtotal =
      threshold > 0 && subtotalAfterDiscountCents >= threshold;

    return {
      shippingCents: freeBySubtotal ? 0 : zone.shippingCostCents,
      zone: this.toPublic(zone),
      freeBecauseSubtotal: freeBySubtotal,
    };
  }

  /**
   * The zone gate on its own, for callers that change a delivery governorate
   * without repricing (an order address correction after checkout). Checking
   * the zone only at checkout would let the correction move an order to a
   * governorate no courier serves — and the stored `governorate` is what the
   * admin filters and the shipping label read.
   */
  async assertUsable(governorateCode: string): Promise<void> {
    await this.activeZone(this.prisma, governorateCode);
  }

  private async activeZone(
    client: Prisma.TransactionClient | PrismaService,
    governorateCode: string,
  ): Promise<{
    code: string;
    nameAr: string;
    nameEn: string;
    shippingCostCents: number;
    freeOverCents: number | null;
    etaMinDays: number;
    etaMaxDays: number;
  }> {
    const zone = await client.shippingZone.findUnique({
      where: { code: governorateCode },
    });
    if (!zone || !zone.isActive) {
      throw new NotFoundException(
        'Shipping zone not available for this governorate',
      );
    }
    return zone;
  }

  async upsertZone(
    dto: Prisma.ShippingZoneUncheckedCreateInput,
  ): Promise<ZonePublic> {
    const zone = await this.prisma.shippingZone.upsert({
      where: { code: dto.code },
      create: dto,
      update: {
        nameAr: dto.nameAr,
        nameEn: dto.nameEn,
        shippingCostCents: dto.shippingCostCents,
        freeOverCents: dto.freeOverCents ?? null,
        etaMinDays: dto.etaMinDays ?? 2,
        etaMaxDays: dto.etaMaxDays ?? 5,
        isActive: dto.isActive ?? true,
      },
    });
    return this.toPublic(zone);
  }

  async listZonesAdmin(): Promise<
    Prisma.ShippingZoneGetPayload<Record<string, never>>[]
  > {
    return this.prisma.shippingZone.findMany({ orderBy: { nameEn: 'asc' } });
  }

  async deleteZone(code: string): Promise<void> {
    await this.prisma.shippingZone.update({
      where: { code },
      data: { isActive: false },
    });
  }

  private toPublic(z: {
    code: string;
    nameAr: string;
    nameEn: string;
    shippingCostCents: number;
    freeOverCents: number | null;
    etaMinDays: number;
    etaMaxDays: number;
  }): ZonePublic {
    return {
      code: z.code,
      nameAr: z.nameAr,
      nameEn: z.nameEn,
      shippingCostCents: z.shippingCostCents,
      freeOverCents: z.freeOverCents,
      etaMinDays: z.etaMinDays,
      etaMaxDays: z.etaMaxDays,
    };
  }
}
