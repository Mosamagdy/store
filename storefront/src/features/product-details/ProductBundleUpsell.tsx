import Link from 'next/link';
import { ArrowLeft, Gift } from 'lucide-react';
import { offersService } from '@/lib/api';

export async function ProductBundleUpsell() {
  const offer = await offersService.listFeaturedBundle();
  if (!offer?.href) return null;

  return (
    <div className="p-6 sm:p-8 rounded-3xl bg-gradient-to-r from-[#13382c] to-[#0a2119] text-white flex flex-col md:flex-row items-center justify-between gap-6 shadow-xl">
      <div className="space-y-2 text-center md:text-right">
        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 text-[#c49d68] text-xs font-bold">
          <Gift className="w-4 h-4" />
          <span>{offer.title || 'عرض مميز'}</span>
        </div>
        {offer.description && (
          <h3 className="text-xl sm:text-2xl font-black">{offer.description}</h3>
        )}
      </div>
      <Link
        href={offer.href}
        className="px-6 py-3.5 rounded-full bg-[#c49d68] hover:bg-[#b08852] text-[#0a2119] font-black text-xs sm:text-sm shrink-0 shadow-lg transition flex items-center gap-2"
      >
        <span>عرض الباقة</span>
        <ArrowLeft className="w-4 h-4" />
      </Link>
    </div>
  );
}