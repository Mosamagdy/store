// Domain Types for E-Commerce Storefront (Matching NestJS DTOs)

export type ProductCategory = 'slimming' | 'skincare' | 'haircare' | 'bundles' | string;

export interface ProductVariant {
  id: string;
  name: string; // e.g. "50 مل", "100 مل", "عبوة ثنائية"
  sku: string;
  price: number;
  originalPrice?: number;
  inStock: boolean;
  stockCount: number;
}

export interface Product {
  id: string;
  slug: string;
  sku?: string;
  name: string;
  subName?: string;
  description: string;
  shortDescription: string;
  category: ProductCategory;
  categoryName: string;
  price: number;
  originalPrice?: number;
  discountPercentage?: number;
  rating: number;
  reviewCount: number;
  salesCount?: number;
  inStock: boolean;
  stockCount: number;
  isBestSeller?: boolean;
  isFeatured?: boolean;
  isNatural?: boolean;
  badge?: string; // e.g. "الأكثر طلباً", "خصم 25%", "جديد"
  images: string[];
  thumbnail: string;
  variants: ProductVariant[];
  ingredients: string[];
  howToUse: string[];
  benefits: string[];
  volumeOrWeight?: string;
}

export interface Category {
  id: string;
  slug: string;
  name: string;
  description: string;
  iconName: string;
  image: string;
  productCount: number;
  featured?: boolean;
}

export interface ShippingZone {
  code: string;
  nameAr: string;
  nameEn: string;
  shippingCost: number; // in EGP (converted from cents)
  shippingCostCents: number;
  freeOverAmount?: number | null; // in EGP
  freeOverCents?: number | null;
  etaMinDays: number;
  etaMaxDays: number;
}

export interface StorePublicSettings {
  storeName: string;
  storeCurrency: string;
  vatPercent: number;
  freeShippingThreshold: number; // in EGP
  freeShippingThresholdCents: number;
}

export interface CartItem {
  id: string; // unique cart line id: productId + variantId
  productId: string;
  variantId: string;
  name: string;
  variantName: string;
  price: number;
  originalPrice?: number;
  image: string;
  quantity: number;
  slug: string;
}

export interface CustomerReview {
  id: string;
  authorName: string;
  authorCity?: string;
  avatarUrl?: string;
  rating: number;
  date: string;
  title: string;
  comment: string;
  isVerifiedPurchase: boolean;
  productId?: string;
  productName?: string;
  resultsTimeline?: string; // e.g. "بعد أسبوعين فقط"
}

export interface DoctorProfile {
  name: string;
  title: string;
  subtitle: string;
  bio: string;
  credentials: string[];
  experienceYears: number;
  imageUrl: string;
  signatureUrl?: string;
  quote: string;
}

export interface FAQItem {
  id: string;
  question: string;
  answer: string;
  category: 'general' | 'slimming' | 'shipping' | 'usage';
}

export interface BlogArticle {
  id: string;
  slug: string;
  title: string;
  excerpt: string;
  content: string;
  coverImage: string;
  category: string;
  author: {
    name: string;
    role: string;
    avatar: string;
  };
  publishedAt: string;
  readingTimeMinutes: number;
  tags: string[];
}

export interface OrderCheckoutInput {
  fullName: string;
  phone: string;
  alternativePhone?: string;
  governorate: string; // zone code or name
  city: string;
  addressDetails: string;
  building?: string;
  landmark?: string;
  email?: string;
  notes?: string;
  paymentMethod: 'COD' | 'ONLINE' | 'cash_on_delivery' | 'card' | 'tamara';
  couponCode?: string;
}

export interface PlacedOrderResult {
  order: {
    id: string;
    orderNumber: string;
    status: string;
    totals: {
      subtotalCents: number;
      discountTotalCents: number;
      shippingCents: number;
      totalCents: number;
      currency?: string;
    };
    receiver?: {
      name: string;
      phone: string;
    };
    address?: {
      governorateCode?: string;
      city?: string;
      street?: string;
    };
    isGuest?: boolean;
    placedAt?: string;
  };
  claimToken?: string;
  replay?: boolean;
}

export interface ValueProposition {
  id: string;
  icon: string;
  title: string;
  description: string;
}

// ——————————————————————————————————————————————————
// Customer Authentication & Profile Types
// ——————————————————————————————————————————————————

export interface AuthUser {
  id: string;
  email: string;
  name?: string | null;
  phone?: string | null;
  role: 'CUSTOMER' | 'ADMIN' | string;
  isGuest?: boolean;
  createdAt?: string;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn?: number;
}

export interface AuthResult {
  user: AuthUser;
  tokens: AuthTokens;
}

export interface RegisterInput {
  email: string;
  password: string;
  name?: string;
}

export interface LoginInput {
  email: string;
  password: string;
}

export interface ClaimAccountInput {
  claimToken: string;
  email: string;
  password: string;
}

export interface UserSummary {
  totalOrders: number;
  activeOrders: number;
  deliveredSpendCents: number;
  wishlistCount: number;
}

export interface SavedAddress {
  id: string;
  userId: string;
  label?: string | null;
  receiverName: string;
  phone: string;
  governorate: string;
  city?: string | null;
  street: string;
  building?: string | null;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreateAddressInput {
  label?: string;
  receiverName: string;
  phone: string;
  governorate: string;
  city?: string;
  street: string;
  building?: string;
  isDefault?: boolean;
}

export interface UpdateAddressInput {
  label?: string;
  receiverName?: string;
  phone?: string;
  governorate?: string;
  city?: string;
  street?: string;
  building?: string;
  isDefault?: boolean;
}

export interface UpdateProfileInput {
  name?: string;
  phone?: string;
}

export interface ChangePasswordInput {
  currentPassword: string;
  newPassword: string;
}

