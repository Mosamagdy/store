import { NotFoundException } from '@nestjs/common';
import { Role, UserStatus } from '@prisma/client';
import { CustomersService } from './customers.service.js';
import { ListCustomersQueryDto } from './dto/list-customers-query.dto.js';

/** Columns an admin must never see through this read surface. */
const SECRET_FIELDS = ['passwordHash', 'tokens'];

function customerRow(id: string): Record<string, unknown> {
  return {
    id,
    email: `${id}@example.com`,
    phone: '+201000000000',
    name: 'Customer ' + id,
    status: UserStatus.ACTIVE,
    createdAt: new Date('2026-01-05T00:00:00.000Z'),
  };
}

function query(overrides: Partial<ListCustomersQueryDto> = {}): ListCustomersQueryDto {
  const dto = new ListCustomersQueryDto();
  Object.assign(dto, overrides);
  return dto;
}

function setup(rows: Record<string, unknown>[] = [customerRow('u1')]) {
  const user = {
    findMany: jest.fn().mockResolvedValue(rows),
    count: jest.fn().mockResolvedValue(rows.length),
    findFirst: jest.fn().mockResolvedValue(null),
  };
  const order = {
    groupBy: jest.fn().mockResolvedValue([
      { userId: 'u1', _count: { _all: 3 }, _sum: { totalCents: 78_500 } },
      { userId: 'u2', _count: { _all: 1 }, _sum: { totalCents: null } },
    ]),
    findMany: jest.fn().mockResolvedValue([]),
  };
  const prisma = {
    user,
    order,
    // $transaction([...]) resolves to the array of queued promises.
    $transaction: jest.fn(async (ops: Promise<unknown>[]) => Promise.all(ops)),
  };
  const tokens = {
    revokeAllForUser: jest.fn().mockResolvedValue(undefined),
  };
  const userStatus = {
    bust: jest.fn().mockResolvedValue(undefined),
    invalidateAccessTokens: jest.fn().mockResolvedValue(undefined),
  };
  const service = new CustomersService(prisma as never, tokens as never, userStatus as never);
  return { service, user, order, prisma, tokens, userStatus };
}

describe('CustomersService', () => {
  describe('list', () => {
    it('selects only non-sensitive customer columns', async () => {
      const { service, user } = setup();
      await service.list(query());
      const select = user.findMany.mock.calls[0][0].select as Record<string, unknown>;
      expect(Object.keys(select).sort()).toEqual([
        'createdAt',
        'email',
        'id',
        'name',
        'phone',
        'status',
      ]);
      for (const secret of SECRET_FIELDS) {
        expect(select).not.toHaveProperty(secret);
      }
    });

    it('restricts the query to real customer accounts (no guests, no admins)', async () => {
      const { service, user } = setup();
      await service.list(query());
      const where = user.findMany.mock.calls[0][0].where as Record<string, unknown>;
      expect(where.role).toBe(Role.CUSTOMER);
      expect(where.isGuest).toBe(false);
    });

    it('searches email, name and phone without leaking other filters', async () => {
      const { service, user } = setup();
      await service.list(query({ q: 'sameh' }));
      const where = user.findMany.mock.calls[0][0].where as {
        OR: { [field: string]: unknown }[];
      };
      const fields = where.OR.map((clause) => Object.keys(clause)[0]);
      expect(fields.sort()).toEqual(['email', 'name', 'phone']);
      expect(where.OR[0]).toEqual({ email: { contains: 'sameh', mode: 'insensitive' } });
    });

    it('excludes unpaid, cancelled and refunded orders from "spent" stats', async () => {
      const { service, order } = setup();
      await service.list(query());
      const status = order.groupBy.mock.calls[0][0].where.status as { in: string[] };
      expect(status.in).toEqual(['PREPARING', 'SHIPPING', 'DELIVERED']);
      expect(status.in).not.toContain('CANCELLED');
      expect(status.in).not.toContain('REFUNDED');
      expect(status.in).not.toContain('AWAITING_PAYMENT');
    });

    it('computes stats for the whole page in one grouped query (no N+1)', async () => {
      const { service, order } = setup([customerRow('u1'), customerRow('u2'), customerRow('u3')]);
      const page = await service.list(query({ limit: 3 }));
      expect(order.groupBy).toHaveBeenCalledTimes(1);
      expect(order.findMany).not.toHaveBeenCalled();
      expect(page.data).toHaveLength(3);
    });

    it('merges per-customer totals and defaults missing stats to zero', async () => {
      const { service } = setup([customerRow('u1'), customerRow('u2'), customerRow('u3')]);
      const page = await service.list(query({ limit: 3 }));
      const rows = page.data as { id: string; ordersCount: number; totalSpentCents: number }[];
      expect(rows[0]).toMatchObject({ id: 'u1', ordersCount: 3, totalSpentCents: 78_500 });
      // A null _sum (no paid money recorded yet) must stay an integer.
      expect(rows[1]).toMatchObject({ id: 'u2', ordersCount: 1, totalSpentCents: 0 });
      expect(rows[2]).toMatchObject({ id: 'u3', ordersCount: 0, totalSpentCents: 0 });
      for (const row of rows) {
        expect(Number.isInteger(row.totalSpentCents)).toBe(true);
      }
    });

    it('paginates with the shared envelope', async () => {
      const { service, user } = setup();
      const page = await service.list(query({ page: 3, limit: 10 }));
      const args = user.findMany.mock.calls[0][0];
      expect(args.skip).toBe(20);
      expect(args.take).toBe(10);
      expect(page.meta).toEqual({ page: 3, limit: 10, total: 1, totalPages: 1 });
    });

    it('orders by the requested column and defaults to newest first', async () => {
      const { service, user } = setup();
      await service.list(query());
      expect(user.findMany.mock.calls[0][0].orderBy).toEqual([{ createdAt: 'desc' }]);
      await service.list(query({ sortBy: 'name', order: 'asc' }));
      expect(user.findMany.mock.calls[1][0].orderBy).toEqual([{ name: 'asc' }]);
    });
  });

  describe('getOne', () => {
    it('404s for an id that is not a customer (guest, admin or unknown)', async () => {
      const { service, user } = setup();
      user.findFirst.mockResolvedValue(null);
      await expect(service.getOne('missing')).rejects.toThrow(NotFoundException);
      const where = user.findFirst.mock.calls[0][0].where as Record<string, unknown>;
      expect(where.role).toBe(Role.CUSTOMER);
    });

    it('returns profile, totals and recent orders without any secret column', async () => {
      const { service, user, order } = setup();
      user.findFirst.mockResolvedValue({
        ...customerRow('u1'),
        addresses: [{ id: 'a1', label: 'Home', phone: '+201000000000' }],
      });
      order.findMany.mockResolvedValue([{ id: 'o1', orderNumber: 'EX-1', totalCents: 25_000 }]);

      const detail = await service.getOne('u1');
      const select = user.findFirst.mock.calls[0][0].select as Record<string, unknown>;
      for (const secret of SECRET_FIELDS) {
        expect(select).not.toHaveProperty(secret);
      }
      expect(select.addresses).toBeDefined();

      const orderSelect = order.findMany.mock.calls[0][0].select as Record<string, unknown>;
      expect(Object.keys(orderSelect).sort()).toEqual([
        'createdAt',
        'currency',
        'id',
        'orderNumber',
        'paymentMethod',
        'paymentStatus',
        'status',
        'totalCents',
      ]);

      expect(detail).toMatchObject({ id: 'u1', ordersCount: 3, totalSpentCents: 78_500 });
      expect(detail.recentOrders).toHaveLength(1);
    });

    it('reports zero spend when the customer has no qualifying orders', async () => {
      const { service, user, order } = setup();
      user.findFirst.mockResolvedValue(customerRow('u9'));
      order.groupBy.mockResolvedValue([]);
      const detail = await service.getOne('u9');
      expect(detail).toMatchObject({ ordersCount: 0, totalSpentCents: 0 });
    });
  });

  describe('updateStatus', () => {
    it('busts status cache and revokes sessions when blocking', async () => {
      const { service, user, tokens, userStatus } = setup();
      user.findFirst.mockResolvedValue({ id: 'u1' });
      user.update = jest.fn().mockResolvedValue(customerRow('u1'));

      await expect(service.updateStatus('u1', UserStatus.BLOCKED)).resolves.toMatchObject({
        id: 'u1',
      });

      expect(userStatus.bust).toHaveBeenCalledWith('u1');
      expect(tokens.revokeAllForUser).toHaveBeenCalledWith('u1');
      expect(userStatus.invalidateAccessTokens).toHaveBeenCalledWith('u1');
    });

    it('busts cache without revoking when unblocking', async () => {
      const { service, user, tokens, userStatus } = setup();
      user.findFirst.mockResolvedValue({ id: 'u1' });
      user.update = jest.fn().mockResolvedValue(customerRow('u1'));

      await service.updateStatus('u1', UserStatus.ACTIVE);

      expect(userStatus.bust).toHaveBeenCalledWith('u1');
      expect(tokens.revokeAllForUser).not.toHaveBeenCalled();
    });
  });
});
