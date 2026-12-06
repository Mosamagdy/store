'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { CartItem, Product, ProductVariant } from '@/types';
import { cartService } from '@/lib/api';
import { mapBackendCartToItems } from '@/lib/cart/map-backend-cart';
import {
  EMPTY_SERVER_PRICING,
  mapBackendPricing,
  type ServerCartPricing,
} from '@/lib/cart/server-pricing';
import type { BackendCartResponse } from '@/lib/api/cart-types';
import { useAuth } from '@/providers/AuthProvider';

const CartDrawer = dynamic(
  () => import('@/components/layout/CartDrawer').then((mod) => mod.CartDrawer),
  { ssr: false }
);

interface CartContextType {
  items: CartItem[];
  addItem: (product: Product, variant?: ProductVariant, quantity?: number) => Promise<void>;
  removeItem: (itemId: string) => Promise<void>;
  updateQuantity: (itemId: string, quantity: number) => Promise<void>;
  clearCart: () => Promise<void>;
  reloadCart: () => Promise<void>;
  applyCoupon: (code: string) => Promise<{ ok: boolean; message: string }>;
  removeCoupon: () => Promise<void>;
  isDrawerOpen: boolean;
  openDrawer: () => void;
  closeDrawer: () => void;
  totalItemsCount: number;
  /** @deprecated Prefer `pricing` — line-sum fallback only while syncing. */
  subtotal: number;
  totalSavings: number;
  /** Server cart totals from last /cart response (QA-0050/0073). */
  pricing: ServerCartPricing;
  isSyncing: boolean;
}

const CartContext = createContext<CartContextType | undefined>(undefined);

export function CartProvider({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isLoading: authLoading, openAuthModal } = useAuth();
  const [items, setItems] = useState<CartItem[]>([]);
  const [pricing, setPricing] = useState<ServerCartPricing>(EMPTY_SERVER_PRICING);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);

  const applyServerCart = useCallback((data: BackendCartResponse | null | undefined) => {
    setItems(mapBackendCartToItems(data));
    setPricing(mapBackendPricing(data));
  }, []);

  const reloadCart = useCallback(async () => {
    setIsSyncing(true);
    try {
      const data = await cartService.getCart();
      applyServerCart(data);
    } catch {
      // keep optimistic state
    } finally {
      setIsSyncing(false);
    }
  }, [applyServerCart]);

  useEffect(() => {
    // Defer cart fetch until after first paint / idle to cut TBT on home.
    let idleId: number | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const run = () => {
      void reloadCart();
    };
    if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
      idleId = window.requestIdleCallback(run, { timeout: 2000 });
    } else {
      timer = setTimeout(run, 2000);
    }
    return () => {
      if (idleId != null && typeof window !== 'undefined' && 'cancelIdleCallback' in window) {
        window.cancelIdleCallback(idleId);
      }
      if (timer) clearTimeout(timer);
    };
  }, [reloadCart]);

  const addItem = async (product: Product, variant?: ProductVariant, quantity = 1) => {
    // Guests must create/login before cart or payment (store policy).
    if (authLoading) return;
    if (!isAuthenticated) {
      openAuthModal(
        'register',
        () => {
          void addItem(product, variant, quantity);
        },
        {
          title: 'سجّل دخولك أولاً',
          subtitle: 'لازم تعمل حساب أو تسجّل دخول قبل إضافة منتجات للسلة أو الدفع.',
        },
      );
      return;
    }

    const previous = items;
    const previousPricing = pricing;
    const selectedVariant = variant || product.variants[0];
    const optimisticId = `${product.id}-${selectedVariant?.id || 'default'}`;

    setItems((prev) => {
      const existing = prev.find((i) => i.productId === product.id);
      if (existing) {
        return prev.map((i) =>
          i.productId === product.id ? { ...i, quantity: i.quantity + quantity } : i
        );
      }
      const newItem: CartItem = {
        id: optimisticId,
        productId: product.id,
        variantId: selectedVariant?.id || 'default',
        name: product.name,
        variantName: selectedVariant?.name || '',
        price: selectedVariant?.price ?? product.price,
        originalPrice: selectedVariant?.originalPrice ?? product.originalPrice,
        image: product.thumbnail || product.images[0],
        quantity,
        slug: product.slug,
      };
      return [...prev, newItem];
    });

    setIsDrawerOpen(true);

    try {
      const data = await cartService.addItem(product.id, quantity);
      applyServerCart(data);
    } catch {
      setItems(previous);
      setPricing(previousPricing);
    }
  };

  const removeItem = async (itemId: string) => {
    const previous = items;
    const previousPricing = pricing;
    setItems((prev) => prev.filter((i) => i.id !== itemId));
    try {
      const data = await cartService.removeItem(itemId);
      applyServerCart(data);
    } catch {
      setItems(previous);
      setPricing(previousPricing);
    }
  };

  const updateQuantity = async (itemId: string, quantity: number) => {
    if (quantity <= 0) {
      await removeItem(itemId);
      return;
    }
    const previous = items;
    const previousPricing = pricing;
    setItems((prev) => prev.map((i) => (i.id === itemId ? { ...i, quantity } : i)));
    try {
      const data = await cartService.updateItemQuantity(itemId, quantity);
      applyServerCart(data);
    } catch {
      setItems(previous);
      setPricing(previousPricing);
    }
  };

  const clearCart = async () => {
    const previous = items;
    const previousPricing = pricing;
    setItems([]);
    setPricing(EMPTY_SERVER_PRICING);
    try {
      await cartService.clearCart();
    } catch {
      setItems(previous);
      setPricing(previousPricing);
    }
  };

  const applyCoupon = async (code: string) => {
    try {
      const data = await cartService.applyCoupon(code.trim());
      applyServerCart(data);
      if (!data?.couponCode) {
        return { ok: false, message: 'كود الخصم غير صحيح أو منتهي الصلاحية' };
      }
      return { ok: true, message: 'تم تطبيق كود الخصم بنجاح' };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : 'تعذر تطبيق كود الخصم',
      };
    }
  };

  const removeCoupon = async () => {
    try {
      const data = await cartService.removeCoupon();
      applyServerCart(data);
    } catch {
      // ignore
    }
  };

  const totalItemsCount = items.reduce((sum, item) => sum + item.quantity, 0);
  const lineSubtotal = items.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const subtotal = pricing.subtotal > 0 || items.length === 0 ? pricing.subtotal : lineSubtotal;
  const totalSavings = items.reduce((sum, item) => {
    if (item.originalPrice && item.originalPrice > item.price) {
      return sum + (item.originalPrice - item.price) * item.quantity;
    }
    return sum;
  }, 0);

  return (
    <CartContext.Provider
      value={{
        items,
        addItem,
        removeItem,
        updateQuantity,
        clearCart,
        reloadCart,
        applyCoupon,
        removeCoupon,
        isDrawerOpen,
        openDrawer: () => setIsDrawerOpen(true),
        closeDrawer: () => setIsDrawerOpen(false),
        totalItemsCount,
        subtotal,
        totalSavings,
        pricing,
        isSyncing,
      }}
    >
      {children}
      {isDrawerOpen && <CartDrawer />}
    </CartContext.Provider>
  );
}

export function useCart() {
  const context = useContext(CartContext);
  if (!context) {
    throw new Error('useCart must be used within a CartProvider');
  }
  return context;
}
