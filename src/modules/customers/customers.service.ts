import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, Role, UserStatus } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service.js';
import { TokenService } from '../auth/token.service.js';
import { UserStatusCacheService } from '../auth/user-status-cache.service.js';
import {
  buildPaginated,
  type Paginated,
} from '../../common/dto/paginated-response.dto.js';
import type { ListCustomersQueryDto } from './dto/list-customers-query.dto.js';

/** Orders that still count towards "money spent" by a customer. */
const SPENT_STATUSES: Prisma.OrderWhereInput['status'] = {
  in: ['PREPARING', 'SHIPPING', 'DELIVERED'],
};

/** Merged into a row when the grouped stats query returned no entry for it. */
const EMPTY_STATS = { ordersCount: 0, totalSpentCents: 0 };

const CUSTOMER_SELECT = {
  id: true,
  email: true,
  phone: true,
  name: true,
  status: true,
  createdAt: true,
} satisfies Prisma.UserSelect;

/**
 * Read-only admin view over registered customer accounts. Guest order
 * contacts and admin accounts are excluded. `passwordHash` and auth tokens
 * are never selected, so they can never leak through this surface.
 */
@Injectable()
export class CustomersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tokens: TokenService,
    private readonly userStatus: UserStatusCacheService,
  ) {}

  async list(query: ListCustomersQueryDto): Promise<Paginated<unknown>> {
    const where: Prisma.UserWhereInput = {
      role: Role.CUSTOMER,
      isGuest: false,
      ...(query.status ? { status: query.status } : {}),
      ...(query.q
        ? {
            OR: [
              { email: { contains: query.q, mode: 'insensitive' } },
              { name: { contains: query.q, mode: 'insensitive' } },
              { phone: { contains: query.q } },
            ],
          }
        : {}),
    };
    const dir = query.order ?? 'desc';
    const orderBy =
      query.sortBy === 'name' ? [{ name: dir }] : [{ createdAt: dir }];

    const [rows, total] = await this.prisma.$transaction([
      this.prisma.user.findMany({
        where,
        select: CUSTOMER_SELECT,
        orderBy,
        skip: query.skip,
        take: query.limit,
      }),
      this.prisma.user.count({ where }),
    ]);

    const stats = await this.spentStats(rows.map((r) => r.id));
    return buildPaginated(
      rows.map((row) => ({ ...row, ...(stats.get(row.id) ?? EMPTY_STATS) })),
      total,
      query.page,
      query.limit,
    );
  }

  async getOne(id: string) {
    const customer = await this.prisma.user.findFirst({
      where: { id, role: Role.CUSTOMER },
      select: {
        ...CUSTOMER_SELECT,
        addresses: {
          select: {
            id: true,
            label: true,
            receiverName: true,
            phone: true,
            governorate: true,
            city: true,
            street: true,
            building: true,
            isDefault: true,
          },
        },
      },
    });
    if (!customer) throw new NotFoundException('Customer not found');

    const [stats, recentOrders] = await Promise.all([
      this.spentStats([customer.id]),
      this.prisma.order.findMany({
        where: { userId: customer.id },
        select: {
          id: true,
          orderNumber: true,
          status: true,
          paymentMethod: true,
          paymentStatus: true,
          totalCents: true,
          currency: true,
          createdAt: true,
        },
        orderBy: { createdAt: 'desc' },
        take: 20,
      }),
    ]);

    return {
      ...customer,
      ...(stats.get(customer.id) ?? EMPTY_STATS),
      recentOrders,
    };
  }

  async updateStatus(id: string, status: UserStatus) {
    const existing = await this.prisma.user.findFirst({
      where: { id, role: Role.CUSTOMER, isGuest: false },
      select: { id: true },
    });
    if (!existing) throw new NotFoundException('Customer not found');

    const updated = await this.prisma.user.update({
      where: { id },
      data: { status },
      select: CUSTOMER_SELECT,
    });

    await this.userStatus.bust(id);
    if (status === UserStatus.BLOCKED) {
      await this.tokens.revokeAllForUser(id);
      await this.userStatus.invalidateAccessTokens(id);
    }

    return updated;
  }

  /** Orders count + money spent per customer, one grouped query per page. */
  private async spentStats(
    userIds: string[],
  ): Promise<Map<string, { ordersCount: number; totalSpentCents: number }>> {
    const stats = new Map<string, { ordersCount: number; totalSpentCents: number }>();
    if (userIds.length === 0) return stats;

    const grouped = await this.prisma.order.groupBy({
      by: ['userId'],
      where: { userId: { in: userIds }, status: SPENT_STATUSES },
      _count: { _all: true },
      _sum: { totalCents: true },
    });
    for (const row of grouped) {
      if (!row.userId) continue;
      stats.set(row.userId, {
        ordersCount: row._count._all,
        totalSpentCents: row._sum.totalCents ?? 0,
      });
    }
    return stats;
  }
}
