'use client';

import Link from 'next/link';
import Image from 'next/image';
import { Minus, Plus, Trash2 } from 'lucide-react';
import { formatPrice } from '@/lib/utils';
import type { CartItem } from '@/types';
import { useRealtimeCatalog } from '@/providers/RealtimeSyncProvider';
import { CartStockAlert } from '@/components/cart/CartStockAlert';

interface CartLineItemProps {
  item: CartItem;
  onUpdateQuantity: (id: string, qty: number) => void;
  onRemove: (id: string) => void;
}

export function CartLineItem({ item, onUpdateQuantity, onRemove }: CartLineItemProps) {
  const { getCartStockIssue } = useRealtimeCatalog();
  const issue = getCartStockIssue(item.productId, item.quantity);

  const handleFix = () => {
    if (!issue) return;
    if (issue.soldOut) onRemove(item.id);
    else onUpdateQuantity(item.id, issue.available);
  };

  return (
    <div className="space-y-0">
      <div className="flex flex-col sm:flex-row items-center gap-4 p-4 sm:p-5 rounded-2xl bg-white border border-[#e5ded3] shadow-xs">
        <div className="relative w-24 h-24 rounded-xl overflow-hidden bg-[#fbf9f5] border border-[#e5ded3] shrink-0">
          <Image
            src={item.image}
            alt={item.name}
            fill
            sizes="96px"
            className="object-cover"
          />
        </div>

        <div className="flex-1 text-center sm:text-right space-y-1">
          <Link
            href={`/products/${item.slug}`}
            className="text-sm sm:text-base font-bold text-[#13382c] hover:text-[#c49d68] transition line-clamp-1"
          >
            {item.name}
          </Link>
          {item.variantName && <p className="text-xs text-[#596b60]">{item.variantName}</p>}
          <div className="text-sm font-extrabold text-[#13382c] pt-1">{formatPrice(item.price)}</div>
        </div>

        <div className="flex items-center border border-[#e5ded3] rounded-xl bg-[#fbf9f5] overflow-hidden">
          <button
            type="button"
            onClick={() => onUpdateQuantity(item.id, item.quantity - 1)}
            className="w-8 h-8 flex items-center justify-center hover:bg-neutral-200 text-neutral-600 transition"
            aria-label="تقليل"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          <span className="w-10 text-center text-xs font-bold text-[#13382c]">{item.quantity}</span>
          <button
            type="button"
            onClick={() => onUpdateQuantity(item.id, item.quantity + 1)}
            className="w-8 h-8 flex items-center justify-center hover:bg-neutral-200 text-neutral-600 transition"
            aria-label="زيادة"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex items-center gap-4">
          <span className="text-sm font-black text-[#13382c] min-w-20 text-left">
            {formatPrice(item.price * item.quantity)}
          </span>
          <button
            type="button"
            onClick={() => onRemove(item.id)}
            className="p-2 text-red-500 hover:text-red-700 hover:bg-red-50 rounded-lg transition"
            title="حذف المنتج"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>
      {issue && <CartStockAlert issue={issue} onFix={handleFix} />}
    </div>
  );
}