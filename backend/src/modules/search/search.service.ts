import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import type { SearchQueryDto } from './dto/search-query.dto.js';

export type SearchEntityType = 'PRODUCT' | 'CATEGORY' | 'CUSTOMER' | 'ORDER';

export interface SearchHit {
  id: string;
  type: SearchEntityType;
  /** Primary label shown in the dropdown. */
  title: string;
  /** Secondary line: SKU, email, total… Never a secret. */
  subtitle: string;
  /** SPA route the dropdown navigates to when the hit is selected. */
  route: string;
}

/**
 * One box, four entities. Each group is an independent `contains` query with
 * `mode: 'insensitive'`, capped at `perType`, and they run concurrently in a
 * single round-trip batch — no joins, no full-text index, no N+1.
 *
 * The dropdown deliberately shows less than the entity pages do: the preview is
 * a locator, so phone numbers are masked and the full value is only visible
 * after navigating to the record.
 */
@Injectable()
export class SearchService {
  constructor(private readonly prisma: PrismaService) {}

  async search(query: SearchQueryDto): Promise<{
    data: SearchHit[];
    meta: { query: string; total: number; perType: number };
  }> {
    const q = query.q.trim();
    if (q.length < 2) {
      return { data: [], meta: { query: q, total: 0, perType: query.perType } };
    }

    const take = query.perType;
    const i = (field: string) => ({
      [field]: { contains: q, mode: 'insensitive' as const },
    });

    const [products, categories, customers, orders] = await Promise.all([
      this.prisma.product.findMany({
        where: { deletedAt: null, OR: [i('sku'), i('nameEn'), i('nameAr')] },
        select: { id: true, sku: true, nameEn: true, nameAr: true, status: true },
        orderBy: { updatedAt: 'desc' },
        take,
      }),
      this.prisma.category.findMany({
        where: { OR: [i('slug'), i('nameEn'), i('nameAr')] },
        select: { id: true, slug: true, nameEn: true, nameAr: true },
        orderBy: { sortOrder: 'asc' },
        take,
      }),
      this.prisma.user.findMany({
        where: {
          role: 'CUSTOMER',
          OR: [{ phone: { contains: q } }, i('email'), i('name')],
        },
        select: { id: true, name: true, email: true, phone: true },
        orderBy: { createdAt: 'desc' },
        take,
      }),
      this.prisma.order.findMany({
        where: {
          OR: [{ receiverPhone: { contains: q } }, i('orderNumber'), i('receiverName')],
        },
        select: {
          id: true,
          orderNumber: true,
          receiverName: true,
          receiverPhone: true,
          status: true,
          totalCents: true,
        },
        orderBy: { createdAt: 'desc' },
        take,
      }),
    ]);

    const hits: SearchHit[] = [
      ...products.map((p) => ({
        id: p.id,
        type: 'PRODUCT' as SearchEntityType,
        title: p.nameAr || p.nameEn,
        subtitle: `${p.sku} · ${p.status}`,
        route: `/products?q=${encodeURIComponent(p.sku)}`,
      })),
      ...categories.map((c) => ({
        id: c.id,
        type: 'CATEGORY' as SearchEntityType,
        title: c.nameAr || c.nameEn,
        subtitle: c.slug,
        route: `/products?q=${encodeURIComponent(c.nameAr || c.nameEn)}`,
      })),
      ...customers.map((u) => ({
        id: u.id,
        type: 'CUSTOMER' as SearchEntityType,
        title: u.name ?? u.email,
        subtitle: `${u.email}${u.phone ? ` · ${maskPhone(u.phone)}` : ''}`,
        route: `/customers?q=${encodeURIComponent(u.email)}`,
      })),
      ...orders.map((o) => ({
        id: o.id,
        type: 'ORDER' as SearchEntityType,
        title: o.orderNumber,
        subtitle: `${o.receiverName} · ${Math.round(o.totalCents / 100)} ج.م · ${o.status}`,
        route: `/orders?q=${encodeURIComponent(o.orderNumber)}`,
      })),
    ];

    return {
      data: hits,
      meta: { query: q, total: hits.length, perType: take },
    };
  }
}

/** 010 1234 5678 -> 010 *234 *678: enough to recognise, not enough to harvest. */
function maskPhone(phone: string): string {
  if (phone.length < 6) return '***';
  return `${phone.slice(0, 3)} ${phone.slice(3, -2).replace(/\d/g, '*')}${phone.slice(-2)}`;
}
