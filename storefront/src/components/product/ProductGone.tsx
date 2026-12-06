import Link from 'next/link';
import { SITE_BRAND } from '@/lib/brand';

export function ProductGone({ slug }: { slug: string }) {
  return (
    <div className="py-24 bg-[#fbf9f5] text-center px-4">
      <p className="text-sm text-[#596b60] mb-2">410 — لم يعد متاحاً</p>
      <h1 className="text-2xl font-black text-[#13382c] mb-3">المنتج لم يعد في الكتالوج</h1>
      <p className="text-sm text-[#596b60] max-w-md mx-auto mb-8">
        «{slug}» أُزيل من متجر {SITE_BRAND.nameAr}. تصفحي بدائلنا الحالية من {SITE_BRAND.legalName}.
      </p>
      <Link
        href="/products"
        className="inline-flex px-6 py-3 rounded-full bg-[#13382c] text-white font-bold text-sm"
      >
        العودة للمنتجات
      </Link>
    </div>
  );
}