/* eslint-disable @typescript-eslint/no-explicit-any -- legacy envelope parsing until full DTO coverage */
import {
  Product,
  Category,
  CustomerReview,
  DoctorProfile,
  FAQItem,
  BlogArticle,
  ProductCategory,
  ShippingZone,
  StorePublicSettings,
  PlacedOrderResult,
  AuthUser,
  AuthResult,
  RegisterInput,
  LoginInput,
  ClaimAccountInput,
  UserSummary,
  SavedAddress,
  CreateAddressInput,
  UpdateAddressInput,
  UpdateProfileInput,
  ChangePasswordInput,
} from '@/types';
import {
  getApiUrl,
  getBackendBaseUrl,
  mocksAllowed,
} from '@/lib/api-config';
import { apiFetch, apiFetchWithStatus, ApiRequestError } from '@/lib/api-fetch';
import { CACHE_TAGS } from '@/lib/cache-tags';
import { mapBackendProduct } from '@/lib/mappers/product';
import { resolveMediaUrl } from '@/lib/media-url';
import { LOCAL_IMAGES } from '@/lib/local-assets';
import type { BackendCartResponse } from '@/lib/api/cart-types';

export { getApiUrl, getBackendBaseUrl, resolveMediaUrl, ApiRequestError };
export { mapBackendProduct };

/** Dynamic mock catalogue — never statically linked into prod client chunks (QA-0075). */
async function loadMockData() {
  if (!mocksAllowed()) return null;
  return import('@/lib/mock-data');
}

// ——————————————————————————————————————————————————
// Guest Cart Token Storage Helper (Browser Client Only)
// ——————————————————————————————————————————————————
const CART_TOKEN_KEY = 'exir_cart_token';

export function getStoredCartToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return localStorage.getItem(CART_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setStoredCartToken(token: string): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(CART_TOKEN_KEY, token);
  } catch {
    // Silently ignore storage errors in private mode
  }
}

export { apiFetch };

// ——————————————————————————————————————————————————
// Data Mappers: Backend Entities -> Storefront Types
// ——————————————————————————————————————————————————

function mapIconName(slug: string): string {
  switch (slug) {
    case 'slimming':
    case 'action-figures':
      return 'Flame';
    case 'skincare':
    case 'building-sets':
      return 'Sparkles';
    case 'haircare':
    case 'educational-toys':
      return 'Feather';
    case 'bundles':
    case 'outdoor-play':
      return 'Gift';
    default:
      return 'Sparkles';
  }
}

function mapBackendCategory(cat: {
  id: string;
  slug: string;
  name: string;
  image?: string | null;
  productCount?: number;
  description?: string;
}): Category {
  return {
    id: cat.id,
    slug: cat.slug,
    name: cat.name,
    description: cat.description || `تركيبات ومستحضرات ${cat.name} الطبيعية والصيدلانية المعتمدة`,
    iconName: mapIconName(cat.slug),
    image: resolveMediaUrl(cat.image) || LOCAL_IMAGES.botanic,
    productCount: cat.productCount || 0,
    featured: true,
  };
}

// ——————————————————————————————————————————————————
// Product Filter Params Interface
// ——————————————————————————————————————————————————
export interface ProductFilterParams {
  category?: string;
  featured?: boolean;
  bestSeller?: boolean;
  minPrice?: number;
  maxPrice?: number;
  search?: string;
  sortBy?: 'popular' | 'price_asc' | 'price_desc' | 'rating' | 'newest';
  limit?: number;
  page?: number;
}

// ——————————————————————————————————————————————————
// 1. Catalog Service (Products & Categories)
// ——————————————————————————————————————————————————
export const catalogService = {
  /**
   * List active categories from GET /api/v1/categories?lang=ar
   */
  async getCategories(): Promise<Category[]> {
    const rawCategories = await apiFetch<any>('/categories?lang=ar', [], {
      tags: [CACHE_TAGS.categories],
      revalidate: 3600,
    });
    const categoryList = Array.isArray(rawCategories)
      ? rawCategories
      : (rawCategories && typeof rawCategories === 'object' && Array.isArray((rawCategories as any).items))
      ? (rawCategories as any).items
      : (rawCategories && typeof rawCategories === 'object' && Array.isArray((rawCategories as any).data))
      ? (rawCategories as any).data
      : [];

    if (categoryList.length > 0) {
      return categoryList.map(mapBackendCategory);
    }
    const mocks = await loadMockData();
    return mocks?.CATEGORIES ?? [];
  },

  async getCategoryBySlug(slug: string): Promise<Category | null> {
    const all = await this.getCategories();
    return all.find((c) => c.slug === slug) ?? null;
  },

  /**
   * Check latest catalogue version from backend sync endpoint.
   * Super-fast query (index scan on live products updatedAt).
   */
  async getCatalogSync(): Promise<{ version: number; lastModified: string | null; count: number } | null> {
    return apiFetch<{ version: number; lastModified: string | null; count: number } | null>(
      '/products/sync',
      null,
      { tags: [CACHE_TAGS.catalog], revalidate: 0 }
    );
  },

  /** Cursor-paginated LIVE slugs for sitemap / ISR. */
  async listProductSlugs(): Promise<{ slug: string; updatedAt: string }[]> {
    const collected: { slug: string; updatedAt: string }[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 20; page++) {
      const qs = new URLSearchParams();
      if (cursor) qs.set('cursor', cursor);
      qs.set('limit', '200');
      const raw = await apiFetchWithStatus<{
        data?: { slug: string; updatedAt: string }[];
        meta?: { nextCursor: string | null };
      }>(`/products/slugs?${qs}`, {
        tags: [CACHE_TAGS.productSlugs],
        revalidate: 3600,
        serverDirect: true,
      });
      if (!raw.data) break;
      const payload = raw.data;
      const rows = Array.isArray(payload)
        ? payload
        : Array.isArray(payload.data)
          ? payload.data
          : [];
      collected.push(...rows);
      const next = !Array.isArray(payload) ? payload.meta?.nextCursor ?? undefined : undefined;
      if (!next) break;
      cursor = next;
    }
    return collected;
  },

  async getProductDetail(
    slug: string
  ): Promise<{ kind: 'ok' | 'gone' | 'missing' | 'busy'; product: Product | null }> {
    const fetchOnce = () =>
      apiFetchWithStatus<Record<string, unknown>>(`/products/${slug}?lang=ar`, {
        tags: [CACHE_TAGS.product(slug), CACHE_TAGS.products],
        revalidate: 60,
        serverDirect: true,
      });
    let res = await fetchOnce();
    // Public catalogue throttle must not brick the PDP — one short retry, then friendly busy.
    if (res.status === 429 || res.status === 503) {
      await new Promise((r) => setTimeout(r, 250));
      res = await fetchOnce();
      if (res.status === 429 || res.status === 503) {
        return { kind: 'busy', product: null };
      }
    }
    if (res.status === 410) return { kind: 'gone', product: null };
    if (res.status === 404) return { kind: 'missing', product: null };
    if (!res.data || typeof res.data !== 'object' || !('id' in res.data)) {
      return { kind: 'missing', product: null };
    }
    return { kind: 'ok', product: mapBackendProduct(res.data) };
  },

  /**
   * List products from GET /api/v1/products
   */
  async getProducts(params?: ProductFilterParams): Promise<Product[]> {
    const query = new URLSearchParams();
    query.set('lang', 'ar');

    if (params?.page) query.set('page', String(params.page));
    if (params?.limit) query.set('limit', String(params.limit));
    if (params?.category && params.category !== 'all') query.set('category', params.category);
    if (params?.search) query.set('q', params.search);

    if (params?.minPrice !== undefined) {
      query.set('minPrice', String(Math.round(params.minPrice * 100)));
    }
    if (params?.maxPrice !== undefined) {
      query.set('maxPrice', String(Math.round(params.maxPrice * 100)));
    }
    if (params?.featured) {
      query.set('featured', 'true');
    }

    if (params?.sortBy) {
      query.set('sort', params.sortBy);
    } else {
      query.set('sort', 'popular');
    }

    const qs = query.toString();
    const raw = await apiFetch<any>(`/products?${qs}`, [], {
      tags: [CACHE_TAGS.products, CACHE_TAGS.catalog],
      revalidate: 60,
    });
    const productList = Array.isArray(raw)
      ? raw
      : (raw && typeof raw === 'object' && Array.isArray((raw as any).items))
      ? (raw as any).items
      : (raw && typeof raw === 'object' && Array.isArray((raw as any).data))
      ? (raw as any).data
      : [];

    if (productList.length > 0) {
      return productList.map(mapBackendProduct);
    }

    const mocks = await loadMockData();
    if (!mocks) return [];

    let result = [...mocks.PRODUCTS];

    if (params?.category && params.category !== 'all') {
      result = result.filter((p) => p.category === params.category);
    }
    if (params?.featured) result = result.filter((p) => p.isFeatured);
    if (params?.bestSeller) result = result.filter((p) => p.isBestSeller);
    if (params?.search) {
      const q = params.search.toLowerCase();
      result = result.filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.description.toLowerCase().includes(q) ||
          p.categoryName.toLowerCase().includes(q)
      );
    }
    if (params?.minPrice !== undefined) result = result.filter((p) => p.price >= params.minPrice!);
    if (params?.maxPrice !== undefined) result = result.filter((p) => p.price <= params.maxPrice!);

    if (params?.sortBy) {
      switch (params.sortBy) {
        case 'price_asc': result.sort((a, b) => a.price - b.price); break;
        case 'price_desc': result.sort((a, b) => b.price - a.price); break;
        case 'rating': result.sort((a, b) => b.rating - a.rating); break;
        default: result.sort((a, b) => (b.salesCount || 0) - (a.salesCount || 0));
      }
    }

    if (params?.limit) result = result.slice(0, params.limit);
    return result;
  },

  /**
   * Product detail from GET /api/v1/products/:idOrSlug?lang=ar
   */
  async getProductBySlug(slug: string): Promise<Product | null> {
    const detail = await this.getProductDetail(slug);
    if (detail.kind === 'ok' && detail.product) return detail.product;
    const mocks = await loadMockData();
    return mocks?.PRODUCTS.find((p) => p.slug === slug) ?? null;
  },

  /**
   * Hero / Featured product selector (resolves dynamically from backend)
   */
  async getFeaturedProduct(): Promise<Product | null> {
    const featured = await this.getProducts({ featured: true, limit: 1 });
    if (featured.length > 0) return featured[0];

    const all = await this.getProducts({ limit: 1 });
    if (all.length > 0) return all[0];

    const mocks = await loadMockData();
    return mocks?.PRODUCTS[0] || null;
  },

  /**
   * Recommended / Related products from GET /api/v1/products/:id/recommendations
   */
  async getRelatedProducts(currentSlug: string, category: ProductCategory, limit = 3): Promise<Product[]> {
    const current = await this.getProductBySlug(currentSlug);
    if (current?.id) {
      const rawRecs = await apiFetch<any[]>(`/products/${current.id}/recommendations?lang=ar`, [], {
        tags: [CACHE_TAGS.products],
        revalidate: 3600,
      });
      if (Array.isArray(rawRecs) && rawRecs.length > 0) {
        return rawRecs.map(mapBackendProduct).slice(0, limit);
      }
    }

    const all = await this.getProducts();
    return all.filter((p) => p.slug !== currentSlug && (p.category === category || p.isBestSeller)).slice(0, limit);
  },
};

// ——————————————————————————————————————————————————
// 2. Shipping Zones Service (R1: GET /api/v1/shipping/zones)
// ——————————————————————————————————————————————————
const DEFAULT_ZONES: ShippingZone[] = [
  { code: 'cairo', nameAr: 'القاهرة', nameEn: 'Cairo', shippingCost: 40, shippingCostCents: 4000, freeOverAmount: 500, etaMinDays: 1, etaMaxDays: 2 },
  { code: 'giza', nameAr: 'الجيزة', nameEn: 'Giza', shippingCost: 40, shippingCostCents: 4000, freeOverAmount: 500, etaMinDays: 1, etaMaxDays: 2 },
  { code: 'alexandria', nameAr: 'الإسكندرية', nameEn: 'Alexandria', shippingCost: 45, shippingCostCents: 4500, freeOverAmount: 500, etaMinDays: 1, etaMaxDays: 3 },
  { code: 'dakahlia', nameAr: 'الدقهلية (المنصورة)', nameEn: 'Dakahlia', shippingCost: 50, shippingCostCents: 5000, freeOverAmount: 500, etaMinDays: 2, etaMaxDays: 3 },
  { code: 'sharqia', nameAr: 'الشرقية (الزقازيق)', nameEn: 'Sharqia', shippingCost: 50, shippingCostCents: 5000, freeOverAmount: 500, etaMinDays: 2, etaMaxDays: 3 },
  { code: 'qalyubia', nameAr: 'القليوبية', nameEn: 'Qalyubia', shippingCost: 45, shippingCostCents: 4500, freeOverAmount: 500, etaMinDays: 1, etaMaxDays: 2 },
  { code: 'gharbia', nameAr: 'الغربية (طنطا)', nameEn: 'Gharbia', shippingCost: 50, shippingCostCents: 5000, freeOverAmount: 500, etaMinDays: 2, etaMaxDays: 3 },
  { code: 'monufia', nameAr: 'المنوفية', nameEn: 'Monufia', shippingCost: 50, shippingCostCents: 5000, freeOverAmount: 500, etaMinDays: 2, etaMaxDays: 3 },
  { code: 'beheira', nameAr: 'البحيرة', nameEn: 'Beheira', shippingCost: 50, shippingCostCents: 5000, freeOverAmount: 500, etaMinDays: 2, etaMaxDays: 3 },
  { code: 'damietta', nameAr: 'دمياط', nameEn: 'Damietta', shippingCost: 50, shippingCostCents: 5000, freeOverAmount: 500, etaMinDays: 2, etaMaxDays: 3 },
  { code: 'port_said', nameAr: 'بورسعيد', nameEn: 'Port Said', shippingCost: 50, shippingCostCents: 5000, freeOverAmount: 500, etaMinDays: 2, etaMaxDays: 3 },
  { code: 'ismailia', nameAr: 'الإسماعيلية', nameEn: 'Ismailia', shippingCost: 50, shippingCostCents: 5000, freeOverAmount: 500, etaMinDays: 2, etaMaxDays: 3 },
  { code: 'suez', nameAr: 'السويس', nameEn: 'Suez', shippingCost: 50, shippingCostCents: 5000, freeOverAmount: 500, etaMinDays: 2, etaMaxDays: 3 },
  { code: 'kafr_el_sheikh', nameAr: 'كفر الشيخ', nameEn: 'Kafr El Sheikh', shippingCost: 55, shippingCostCents: 5500, freeOverAmount: 500, etaMinDays: 2, etaMaxDays: 4 },
  { code: 'faiyum', nameAr: 'الفيوم', nameEn: 'Faiyum', shippingCost: 55, shippingCostCents: 5500, freeOverAmount: 500, etaMinDays: 2, etaMaxDays: 4 },
  { code: 'beni_suef', nameAr: 'بني سويف', nameEn: 'Beni Suef', shippingCost: 55, shippingCostCents: 5500, freeOverAmount: 500, etaMinDays: 2, etaMaxDays: 4 },
  { code: 'minya', nameAr: 'المنيا', nameEn: 'Minya', shippingCost: 60, shippingCostCents: 6000, freeOverAmount: 500, etaMinDays: 3, etaMaxDays: 4 },
  { code: 'asyut', nameAr: 'أسيوط', nameEn: 'Asyut', shippingCost: 60, shippingCostCents: 6000, freeOverAmount: 500, etaMinDays: 3, etaMaxDays: 4 },
  { code: 'sohag', nameAr: 'سوهاج', nameEn: 'Sohag', shippingCost: 65, shippingCostCents: 6500, freeOverAmount: 500, etaMinDays: 3, etaMaxDays: 5 },
  { code: 'qena', nameAr: 'قنا', nameEn: 'Qena', shippingCost: 65, shippingCostCents: 6500, freeOverAmount: 500, etaMinDays: 3, etaMaxDays: 5 },
  { code: 'luxor', nameAr: 'الأقصر', nameEn: 'Luxor', shippingCost: 70, shippingCostCents: 7000, freeOverAmount: 500, etaMinDays: 3, etaMaxDays: 5 },
  { code: 'aswan', nameAr: 'أسوان', nameEn: 'Aswan', shippingCost: 70, shippingCostCents: 7000, freeOverAmount: 500, etaMinDays: 3, etaMaxDays: 5 },
  { code: 'red_sea', nameAr: 'البحر الأحمر', nameEn: 'Red Sea', shippingCost: 75, shippingCostCents: 7500, freeOverAmount: 500, etaMinDays: 3, etaMaxDays: 5 },
];

export const shippingService = {
  async getZones(lang = 'ar'): Promise<ShippingZone[]> {
    const raw = await apiFetch<any[]>(`/shipping/zones?lang=${lang}`, [], {
      tags: [CACHE_TAGS.shipping],
      revalidate: 86400,
    });
    if (Array.isArray(raw) && raw.length > 0) {
      return raw.map((z) => ({
        code: z.code.toLowerCase(),
        nameAr: z.nameAr,
        nameEn: z.nameEn,
        shippingCost: z.shippingCostCents / 100,
        shippingCostCents: z.shippingCostCents,
        freeOverAmount: z.freeOverCents ? z.freeOverCents / 100 : null,
        freeOverCents: z.freeOverCents,
        etaMinDays: z.etaMinDays || 1,
        etaMaxDays: z.etaMaxDays || 3,
      }));
    }
    // Fail closed unless mocks are explicitly allowed (QA-0073).
    return mocksAllowed() ? DEFAULT_ZONES : [];
  },

};

// ——————————————————————————————————————————————————
// 3. Settings Service (S1: GET /api/v1/settings/public)
// ——————————————————————————————————————————————————
export const settingsService = {
  async getPublicSettings(): Promise<StorePublicSettings> {
    const raw = await apiFetch<Record<string, any>>('/settings/public', {}, {
      tags: [CACHE_TAGS.settings],
      revalidate: 3600,
    });
    const freeCents = Number(raw['shipping.freeShippingThresholdCents']) || 50000;
    return {
      storeName: String(raw['store.name'] || 'إكسير - صيدلانيات الطبيعة'),
      storeCurrency: String(raw['store.currency'] || 'ج.م'),
      vatPercent: Number(raw['pricing.vatPercent']) || 0,
      freeShippingThreshold: freeCents / 100,
      freeShippingThresholdCents: freeCents,
    };
  },
};

// ——————————————————————————————————————————————————
// 4. Cart Service (Folder 09: /api/v1/cart with X-Cart-Token)
// ——————————————————————————————————————————————————
export type { BackendCartResponse } from '@/lib/api/cart-types';

export const cartService = {
  async getCart(token?: string | null): Promise<BackendCartResponse | null> {
    const cartToken = token || getStoredCartToken();
    const data = await apiFetch<BackendCartResponse | null>('/cart', null, {
      cartToken,
      revalidate: 0,
    });
    if (data?.cartToken) {
      setStoredCartToken(data.cartToken);
    }
    return data;
  },

  async addItem(productId: string, quantity = 1, token?: string | null): Promise<BackendCartResponse | null> {
    const cartToken = token || getStoredCartToken();
    const data = await apiFetch<BackendCartResponse | null>('/cart/items', null, {
      method: 'POST',
      body: JSON.stringify({ productId, quantity }),
      cartToken,
    });
    if (data?.cartToken) {
      setStoredCartToken(data.cartToken);
    }
    return data;
  },

  async updateItemQuantity(itemId: string, quantity: number, token?: string | null): Promise<BackendCartResponse | null> {
    const cartToken = token || getStoredCartToken();
    return apiFetch<BackendCartResponse | null>(`/cart/items/${itemId}`, null, {
      method: 'PATCH',
      body: JSON.stringify({ quantity }),
      cartToken,
    });
  },

  async removeItem(itemId: string, token?: string | null): Promise<BackendCartResponse | null> {
    const cartToken = token || getStoredCartToken();
    return apiFetch<BackendCartResponse | null>(`/cart/items/${itemId}`, null, {
      method: 'DELETE',
      cartToken,
    });
  },

  async applyCoupon(code: string, token?: string | null): Promise<BackendCartResponse | null> {
    const cartToken = token || getStoredCartToken();
    return apiFetch<BackendCartResponse | null>('/cart/coupon', null, {
      method: 'POST',
      body: JSON.stringify({ code }),
      cartToken,
    });
  },

  async removeCoupon(token?: string | null): Promise<BackendCartResponse | null> {
    const cartToken = token || getStoredCartToken();
    return apiFetch<BackendCartResponse | null>('/cart/coupon', null, {
      method: 'DELETE',
      cartToken,
    });
  },

  async clearCart(token?: string | null): Promise<void> {
    const cartToken = token || getStoredCartToken();
    await apiFetch('/cart', null, {
      method: 'DELETE',
      cartToken,
    });
  },

  async mergeCart(guestToken: string, token?: string | null): Promise<BackendCartResponse | null> {
    return apiFetch<BackendCartResponse | null>('/cart/merge', null, {
      method: 'POST',
      cartToken: guestToken,
      authToken: token,
    });
  },
};

// ——————————————————————————————————————————————————
// 5. Checkout Service (Folder 13: /api/v1/checkout)
// ——————————————————————————————————————————————————
export interface CheckoutPayload {
  paymentMethod: 'COD' | 'ONLINE';
  shippingAddress: {
    governorateCode: string;
    city: string;
    street: string;
    building?: string;
    landmark?: string;
  };
  customer?: {
    name?: string;
    phone?: string;
    email?: string;
  };
  couponCode?: string;
  notes?: string;
  confirm?: boolean;
}

export const checkoutService = {
  async preview(payload: CheckoutPayload, token?: string | null) {
    const cartToken = token || getStoredCartToken();
    return apiFetch<any>('/checkout/preview', null, {
      method: 'POST',
      body: JSON.stringify(payload),
      cartToken,
    });
  },

  async placeOrder(
    payload: CheckoutPayload,
    token?: string | null,
    /** Stable per checkout attempt — caller must reuse on retry (QA-0051). */
    idempotencyKey?: string,
  ): Promise<PlacedOrderResult | null> {
    const cartToken = token || getStoredCartToken();
    if (!idempotencyKey) {
      throw new ApiRequestError('Idempotency-Key is required', 400, 'BAD_REQUEST');
    }

    // R4-0002: retry SERVICE_BUSY / 503 with the SAME Idempotency-Key (max 3).
    const maxAttempts = 3;
    let lastError: unknown;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        return await apiFetch<PlacedOrderResult | null>('/checkout', null, {
          method: 'POST',
          body: JSON.stringify({ ...payload, confirm: true, idempotencyKey }),
          cartToken,
          idempotencyKey,
          throwOnError: true,
        });
      } catch (err) {
        lastError = err;
        const busy =
          err instanceof ApiRequestError &&
          (err.status === 503 || err.code === 'SERVICE_BUSY');
        if (!busy || attempt === maxAttempts) throw err;
        const retryAfterHeader =
          typeof (err as ApiRequestError & { retryAfter?: string }).retryAfter === 'string'
            ? Number((err as ApiRequestError & { retryAfter?: string }).retryAfter)
            : NaN;
        const baseMs = Number.isFinite(retryAfterHeader) ? retryAfterHeader * 1000 : 400 * attempt;
        const jitter = Math.floor(Math.random() * 350);
        await new Promise((r) => setTimeout(r, baseMs + jitter));
      }
    }
    throw lastError;
  },
};

// ——————————————————————————————————————————————————
// 6. Orders Service (Folder 14: Tracking & Customer Orders)
// ——————————————————————————————————————————————————
export const ordersService = {
  async trackOrder(orderNumber: string, email: string) {
    return apiFetch<any>('/orders/track', null, {
      method: 'POST',
      body: JSON.stringify({ orderNumber, email }),
    });
  },
};

// ——————————————————————————————————————————————————
// 6b. Payments (Paymob Unified Checkout — full-page redirect, QA-0066)
// ——————————————————————————————————————————————————
export type CreatePaymobPaymentResult =
  | {
      status: 'STARTED';
      paymentId: string;
      provider: string;
      checkoutUrl: string;
      clientSecret?: string | null;
      publicKey?: string | null;
    }
  | { status: 'NOT_STARTED'; provider: string; message: string };

export type PaymentStatusResult = {
  id: string;
  orderNumber: string;
  status: string;
  paymentStatus: string;
  paymentMethod: string;
  totalCents: number;
  currency: string;
  expiresAt?: string | null;
  payments?: Array<{
    id: string;
    status: string;
    failureReason?: string | null;
    paidAt?: string | null;
  }>;
};

export const paymentsService = {
  /** POST /payments/paymob/create — returns hosted checkout URL (never embed iframe). */
  async createPaymobPayment(input: {
    orderId: string;
    accessToken?: string;
    claimToken?: string;
    orderNumber?: string;
    email?: string;
    phone?: string;
  }): Promise<CreatePaymobPaymentResult> {
    return apiFetch<CreatePaymobPaymentResult>('/payments/paymob/create', null as unknown as CreatePaymobPaymentResult, {
      method: 'POST',
      body: JSON.stringify(input),
      throwOnError: true,
    });
  },

  /** GET /payments/paymob/status/:orderId — display-only; never trust redirect query. */
  async getPaymobStatus(
    orderId: string,
    proof: {
      accessToken?: string;
      claimToken?: string;
      orderNumber?: string;
      email?: string;
      phone?: string;
    } = {},
  ): Promise<PaymentStatusResult> {
    const q = new URLSearchParams();
    if (proof.accessToken) q.set('accessToken', proof.accessToken);
    if (proof.claimToken) q.set('claimToken', proof.claimToken);
    if (proof.orderNumber) q.set('orderNumber', proof.orderNumber);
    if (proof.email) q.set('email', proof.email);
    if (proof.phone) q.set('phone', proof.phone);
    const qs = q.toString();
    return apiFetch<PaymentStatusResult>(
      `/payments/paymob/status/${orderId}${qs ? `?${qs}` : ''}`,
      null as unknown as PaymentStatusResult,
      { throwOnError: true },
    );
  },
};

// ——————————————————————————————————————————————————
// 7. Marketing Service (Doctor, Reviews, FAQs, Blog)
// ——————————————————————————————————————————————————
export const marketingService = {
  async getDoctorProfile(): Promise<DoctorProfile> {
    const mocks = await loadMockData();
    return apiFetch(
      '/marketing/doctor',
      mocks?.DOCTOR_PROFILE ?? (null as unknown as DoctorProfile),
      {
        tags: [CACHE_TAGS.marketing],
        revalidate: 86400,
      },
    );
  },

  async getReviews(limit?: number): Promise<CustomerReview[]> {
    const mocks = await loadMockData();
    const reviews = await apiFetch<CustomerReview[]>(
      '/marketing/reviews',
      mocks?.CUSTOMER_REVIEWS ?? [],
      {
        tags: [CACHE_TAGS.marketing],
        revalidate: 3600,
      },
    );
    return limit ? reviews.slice(0, limit) : reviews;
  },

  async getFAQs(category?: string): Promise<FAQItem[]> {
    const mocks = await loadMockData();
    const faqs = await apiFetch<FAQItem[]>('/marketing/faqs', mocks?.FAQ_ITEMS ?? [], {
      tags: [CACHE_TAGS.marketing],
      revalidate: 86400,
    });
    return category ? faqs.filter((f) => f.category === category) : faqs;
  },

  async getBlogArticles(limit?: number): Promise<BlogArticle[]> {
    const mocks = await loadMockData();
    const articles = await apiFetch<BlogArticle[]>('/blog', mocks?.BLOG_ARTICLES ?? [], {
      tags: [CACHE_TAGS.marketing],
      revalidate: 3600,
    });
    return limit ? articles.slice(0, limit) : articles;
  },

  async getArticleBySlug(slug: string): Promise<BlogArticle | null> {
    const mocks = await loadMockData();
    const fallback = mocks?.BLOG_ARTICLES.find((a) => a.slug === slug) ?? null;
    return apiFetch<BlogArticle | null>(`/blog/${slug}`, fallback, {
      tags: [CACHE_TAGS.marketing],
      revalidate: 3600,
    });
  },
};

export const offersService = {
  async listFeaturedBundle(): Promise<{ title?: string; href?: string; description?: string } | null> {
    const raw = await apiFetch<
      Array<{ id: string; title?: string; labelAr?: string; ctaUrl?: string; bundleSlug?: string }>
    >('/offers?lang=ar', [], { tags: [CACHE_TAGS.offers], revalidate: 600 });
    const list = Array.isArray(raw) ? raw : [];
    const bundle = list.find((o) => o.bundleSlug || o.ctaUrl);
    if (!bundle) return null;
    return {
      title: bundle.labelAr || bundle.title,
      description: bundle.title,
      href: bundle.ctaUrl || (bundle.bundleSlug ? `/products/${bundle.bundleSlug}` : undefined),
    };
  },
};

// ——————————————————————————————————————————————————
// 8. Reviews Service (Public Reviews & User Submission)
// ——————————————————————————————————————————————————
export interface CreateReviewPayload {
  productId: string;
  rating: number;
  comment?: string;
  name: string;
  email?: string;
}

export const reviewsService = {
  async getReviews(productId?: string, limit = 20): Promise<CustomerReview[]> {
    const query = new URLSearchParams();
    if (productId) query.set('productId', productId);
    if (limit) query.set('limit', String(limit));
    const qs = query.toString() ? `?${query.toString()}` : '';

    const raw = await apiFetch<any>(`/reviews${qs}`, [], {
      tags: [CACHE_TAGS.reviews],
      revalidate: 120,
    });
    const list = Array.isArray(raw)
      ? raw
      : (raw && typeof raw === 'object' && Array.isArray((raw as any).items))
      ? (raw as any).items
      : (raw && typeof raw === 'object' && Array.isArray((raw as any).data))
      ? (raw as any).data
      : [];

    if (list.length > 0) {
      return list.map((r: any) => ({
        id: r.id,
        authorName: r.authorName || r.name || 'عميل معتمد',
        authorCity: r.authorCity || 'مصر',
        rating: r.rating || 5,
        date: r.createdAt ? new Date(r.createdAt).toLocaleDateString('ar-EG') : 'مؤخراً',
        title: r.productName || 'تجربة ممتازة مع إكسير',
        comment: r.comment || '',
        isVerifiedPurchase: Boolean(r.isVerifiedPurchase ?? true),
        productId: r.productId,
      }));
    }
    const mocks = await loadMockData();
    return mocks?.CUSTOMER_REVIEWS ?? [];
  },

  async submitReview(payload: CreateReviewPayload): Promise<{ success: boolean; message: string; review?: any }> {
    try {
      const res = await apiFetch<any>('/reviews', null, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      if (res && (res.id || res.message)) {
        return {
          success: true,
          message: res.message || 'تم إرسال تقييمك بنجاح!',
          review: res,
        };
      }
      return { success: false, message: 'تعذر إرسال التقييم. حاول مرة أخرى.' };
    } catch (err) {
      const message =
        err instanceof Error && err.message
          ? err.message
          : 'تعذر إرسال التقييم. حاول مرة أخرى.';
      return { success: false, message };
    }
  },
};

// ——————————————————————————————————————————————————
// 9. Auth Service (/api/v1/auth)
// ——————————————————————————————————————————————————
async function bffAuth<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
      'X-CSRF': '1',
    },
    credentials: 'include',
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg =
      typeof json?.message === 'string'
        ? json.message
        : Array.isArray(json?.message)
          ? json.message.join(', ')
          : 'Authentication failed';
    throw new ApiRequestError(msg, res.status, json?.code);
  }
  return json as T;
}

export const authService = {
  async register(payload: RegisterInput): Promise<AuthResult> {
    const { user } = await bffAuth<{ user: AuthUser }>('/api/auth/register', payload);
    return { user, tokens: { accessToken: '', refreshToken: '' } };
  },

  async login(payload: LoginInput): Promise<AuthResult> {
    const { user } = await bffAuth<{ user: AuthUser }>('/api/auth/login', payload);
    return { user, tokens: { accessToken: '', refreshToken: '' } };
  },

  async logout(): Promise<void> {
    try {
      await bffAuth('/api/auth/logout');
    } catch {
      // best effort
    }
  },

  async refreshSession(): Promise<AuthUser | null> {
    const json = await bffAuth<{ user: AuthUser | null }>('/api/auth/refresh');
    return json.user ?? null;
  },

  async claimAccount(payload: ClaimAccountInput): Promise<AuthResult> {
    // QA-0002 / QA-0025: BFF sets httpOnly sf_at/sf_rt; never return tokens to JS.
    const { user } = await bffAuth<{ user: AuthUser }>('/api/auth/claim-account', payload);
    return { user, tokens: { accessToken: '', refreshToken: '' } };
  },
};

// ——————————————————————————————————————————————————
// 10. Customer Profile & Addresses Service (/api/v1/me)
// ——————————————————————————————————————————————————
export const userService = {
  async getMe(): Promise<AuthUser | null> {
    return apiFetch<AuthUser | null>('/me', null, {
      method: 'GET',
      revalidate: 0,
      throwOnError: true,
    });
  },

  async updateProfile(payload: UpdateProfileInput): Promise<AuthUser> {
    return apiFetch<AuthUser>('/me', null as unknown as AuthUser, {
      method: 'PATCH',
      body: JSON.stringify(payload),
      throwOnError: true,
    });
  },

  async getSummary(): Promise<UserSummary> {
    return apiFetch<UserSummary>(
      '/me/summary',
      { totalOrders: 0, activeOrders: 0, deliveredSpendCents: 0, wishlistCount: 0 },
      { method: 'GET', revalidate: 0, throwOnError: true }
    );
  },

  async changePassword(payload: ChangePasswordInput): Promise<{ updated: boolean }> {
    return apiFetch<{ updated: boolean }>('/me/password', { updated: false }, {
      method: 'POST',
      body: JSON.stringify(payload),
      throwOnError: true,
    });
  },

  async getAddresses(): Promise<SavedAddress[]> {
    return apiFetch<SavedAddress[]>('/me/addresses', [], {
      method: 'GET',
      revalidate: 0,
    });
  },

  async getAddress(id: string): Promise<SavedAddress | null> {
    return apiFetch<SavedAddress | null>(`/me/addresses/${id}`, null, {
      method: 'GET',
      revalidate: 0,
    });
  },

  async createAddress(payload: CreateAddressInput): Promise<SavedAddress> {
    return apiFetch<SavedAddress>('/me/addresses', null as unknown as SavedAddress, {
      method: 'POST',
      body: JSON.stringify(payload),
      throwOnError: true,
    });
  },

  async updateAddress(id: string, payload: UpdateAddressInput): Promise<SavedAddress> {
    return apiFetch<SavedAddress>(`/me/addresses/${id}`, null as unknown as SavedAddress, {
      method: 'PATCH',
      body: JSON.stringify(payload),
      throwOnError: true,
    });
  },

  async deleteAddress(id: string): Promise<{ deleted: boolean }> {
    return apiFetch<{ deleted: boolean }>(`/me/addresses/${id}`, { deleted: false }, {
      method: 'DELETE',
      throwOnError: true,
    });
  },

  async setDefaultAddress(id: string): Promise<SavedAddress> {
    return apiFetch<SavedAddress>(`/me/addresses/${id}/default`, null as unknown as SavedAddress, {
      method: 'POST',
      throwOnError: true,
    });
  },
};

