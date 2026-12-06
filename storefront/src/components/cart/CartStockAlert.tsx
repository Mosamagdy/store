'use client';

import React from 'react';
import { AlertTriangle, PackageX } from 'lucide-react';

export interface CartStockIssue {
  productId: string;
  requested: number;
  available: number;
  soldOut: boolean;
}

interface CartStockAlertProps {
  issue: CartStockIssue;
  onFix: () => void;
}

export function CartStockAlert({ issue, onFix }: CartStockAlertProps) {
  const label = issue.soldOut
    ? 'نفدت الكمية — هذا المنتج غير متاح حالياً'
    : `متبقي ${issue.available} فقط في المخزون (طلبتِ ${issue.requested})`;

  return (
    <div
      className="mt-2 p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-900 flex flex-col sm:flex-row sm:items-center gap-2"
      role="status"
    >
      <div className="flex items-start gap-1.5 flex-1">
        {issue.soldOut ? (
          <PackageX className="w-4 h-4 shrink-0 mt-0.5" aria-hidden />
        ) : (
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden />
        )}
        <span className="font-bold leading-snug">{label}</span>
      </div>
      <button
        type="button"
        onClick={onFix}
        className="shrink-0 px-3 py-1.5 rounded-lg bg-[#13382c] hover:bg-[#1c4e3e] text-white font-bold transition text-[11px]"
      >
        {issue.soldOut ? 'إزالة من السلة' : `تعديل إلى ${issue.available}`}
      </button>
    </div>
  );
}