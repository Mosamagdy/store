import type { SeedClient } from './seed-utils.js';
import { createIfMissing, seedLog } from './seed-utils.js';

/**
 * Egypt's 27 governorates as shipping zones (PROJECT_STRUCTURE.md:
 * "shipping-zones.seed.ts # 27 governorates"). Cost/ETA are seed defaults
 * (integer piastres); seeded create-if-missing so admin repricing survives a
 * re-run. Codes are lowercase-ascii slugs used as the zone `code`.
 */
const ZONES: Array<{ code: string; nameEn: string; nameAr: string }> = [
  { code: 'cairo', nameEn: 'Cairo', nameAr: 'القاهرة' },
  { code: 'giza', nameEn: 'Giza', nameAr: 'الجيزة' },
  { code: 'alexandria', nameEn: 'Alexandria', nameAr: 'الإسكندرية' },
  { code: 'port-said', nameEn: 'Port Said', nameAr: 'بورسعيد' },
  { code: 'suez', nameEn: 'Suez', nameAr: 'السويس' },
  { code: 'dakahlia', nameEn: 'Dakahlia', nameAr: 'الدقهلية' },
  { code: 'sharqia', nameEn: 'Sharqia', nameAr: 'الشرقية' },
  { code: 'qalyubia', nameEn: 'Qalyubia', nameAr: 'القليوبية' },
  { code: 'beheira', nameEn: 'Beheira', nameAr: 'البحيرة' },
  { code: 'gharbia', nameEn: 'Gharbia', nameAr: 'الغربية' },
  { code: 'monufia', nameEn: 'Monufia', nameAr: 'المنوفية' },
  { code: 'kafr-el-sheikh', nameEn: 'Kafr El Sheikh', nameAr: 'كفر الشيخ' },
  { code: 'damietta', nameEn: 'Damietta', nameAr: 'دمياط' },
  { code: 'ismailia', nameEn: 'Ismailia', nameAr: 'الإسماعيلية' },
  { code: 'north-sinai', nameEn: 'North Sinai', nameAr: 'شمال سيناء' },
  { code: 'south-sinai', nameEn: 'South Sinai', nameAr: 'جنوب سيناء' },
  { code: 'matrouh', nameEn: 'Matrouh', nameAr: 'مطروح' },
  { code: 'red-sea', nameEn: 'Red Sea', nameAr: 'البحر الأحمر' },
  { code: 'new-valley', nameEn: 'New Valley', nameAr: 'الوادي الجديد' },
  { code: 'minya', nameEn: 'Minya', nameAr: 'المنيا' },
  { code: 'beni-suef', nameEn: 'Beni Suef', nameAr: 'بني سويف' },
  { code: 'fayoum', nameEn: 'Fayoum', nameAr: 'الفيوم' },
  { code: 'assyut', nameEn: 'Assiut', nameAr: 'أسيوط' },
  { code: 'sohag', nameEn: 'Sohag', nameAr: 'سوهاج' },
  { code: 'qena', nameEn: 'Qena', nameAr: 'قنا' },
  { code: 'luxor', nameEn: 'Luxor', nameAr: 'الأقصر' },
  { code: 'aswan', nameEn: 'Aswan', nameAr: 'أسوان' },
];

export async function seedShippingZones(client: SeedClient): Promise<void> {
  let created = 0;
  for (const zone of ZONES) {
    const outcome = await createIfMissing(
      () => client.shippingZone.findUnique({ where: { code: zone.code } }),
      () =>
        client.shippingZone.create({
          data: {
            code: zone.code,
            nameEn: zone.nameEn,
            nameAr: zone.nameAr,
            shippingCostCents: 10_000, // 100.00 EGP default
            freeOverCents: 50_000, // free above 500.00 EGP
            etaMinDays: 2,
            etaMaxDays: 5,
            isActive: true,
          },
        }),
    );
    if (outcome === 'created') created += 1;
  }
  seedLog('shipping-zones', `${created}/${ZONES.length} created`);
}
