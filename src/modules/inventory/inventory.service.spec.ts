import { ProductStatus } from '@prisma/client';
import { InventoryService } from './inventory.service.js';
import type { ListInventoryQueryDto } from './dto/list-inventory-query.dto.js';
import type { AdjustStockDto } from './dto/adjust-stock.dto.js';

/**
 * A product exactly as `INVENTORY_SELECT` returns it: the admin table renders the
 * category and the price, so a fake that leaves them out would let the service
 * pass here and crash against the real database.
 */
interface Row {
  id: string;
  sku: string;
  slug: string;
  nameEn: string;
  nameAr: string;
  status: string;
  totalStock: number;
  availableStock: number;
  reservedStock: number;
  lowStockThreshold: number;
  basePriceCents: number;
  category: { slug: string; nameAr: string };
}

const row = (overrides: Partial<Row> = {}): Row => ({
  id: 'p1',
  sku: 'EXR-1',
  slug: 'paracetamol-500',
  nameEn: 'Toy',
  nameAr: 'لعبة',
  status: 'LIVE',
  totalStock: 10,
  availableStock: 8,
  reservedStock: 2,
  lowStockThreshold: 5,
  basePriceCents: 4200,
  category: { slug: 'pain-relievers', nameAr: 'مسكنات الألم' },
  ...overrides,
});

/** A ledger row as the newest-movement query returns it. */
interface MovementRow {
  productId: string;
  createdAt: Date;
  reasonCode: string;
  quantityDelta: number;
  stockAfter: number;
}

const movementRow = (
  productId: string,
  overrides: Partial<MovementRow> = {},
): MovementRow => ({
  productId,
  createdAt: new Date('2026-11-08T09:30:00.000Z'),
  reasonCode: 'ADMIN_ADJUST_IN',
  quantityDelta: 12,
  stockAfter: 20,
  ...overrides,
});

interface Options {
  /** Ids the SQL state filter answers with. */
  matchedIds?: string[];
  /** Rows the database returns for the page. */
  rows?: Row[];
  count?: number;
  /** Rows the newest-movement query answers with. */
  movements?: MovementRow[];
  /** Answers for the three summary aggregates. */
  summary?: {
    units?: number;
    available?: number;
    valueCents?: bigint;
    out?: number;
    low?: number;
  };
  /** The transaction client an interactive `$transaction` callback should get. */
  tx?: FakeTx;
}

/** Prisma's transaction client, as far as these tests use it. */
interface FakeTx {
  $executeRaw: jest.Mock;
  product: {
    findUnique: jest.Mock;
    findFirst: jest.Mock;
    findUniqueOrThrow: jest.Mock;
    findFirstOrThrow: jest.Mock;
  };
}

function fakeTx(overrides: Partial<FakeTx> = {}): FakeTx {
  const baseProduct = {
    findUnique: jest.fn().mockResolvedValue(null),
    findFirst: jest.fn().mockResolvedValue({ id: 'p1' }),
    findUniqueOrThrow: jest.fn().mockResolvedValue(row()),
    findFirstOrThrow: jest.fn().mockResolvedValue(row()),
  };
  return {
    $executeRaw: jest.fn().mockResolvedValue(1),
    ...overrides,
    product: { ...baseProduct, ...(overrides.product ?? {}) },
  };
}

/**
 * One `$queryRaw` mock answering every statement by its shape, because the
 * service shares a single client between the state filter, the newest-movement
 * lookup and the summary aggregates. Returning one shape for all of them is how
 * a fake hides a broken caller.
 */
function rawResponder(options: Options) {
  const calls: string[] = [];
  const summary = options.summary ?? {};
  const queryRaw = jest.fn(
    (strings: TemplateStringsArray, ...values: unknown[]) => {
      const sql = strings.join('');
      const fragment = (values[0] as { sql?: string } | undefined)?.sql ?? '';
      calls.push(sql + fragment);

      if (sql.includes('FROM "StockMovement"')) {
        return Promise.resolve(options.movements ?? []);
      }
      if (sql.includes('SUM("totalStock")')) {
        return Promise.resolve([
          {
            units: summary.units ?? 0,
            available: summary.available ?? 0,
            valueCents: summary.valueCents ?? 0n,
          },
        ]);
      }
      if (sql.includes('COUNT(*)::int')) {
        // The empty-shelf count and the low-shelf count differ only by their WHERE.
        const low = sql.includes('"availableStock" > 0');
        return Promise.resolve([{ count: low ? (summary.low ?? 0) : (summary.out ?? 0) }]);
      }
      if (sql.includes('SELECT id FROM "Product"')) {
        return Promise.resolve(
          (options.matchedIds ?? []).map((id) => ({ id })),
        );
      }
      return Promise.resolve([]);
    },
  );
  return { queryRaw, calls };
}

function setup(options: Options = {}) {
  const findMany = jest.fn().mockResolvedValue(options.rows ?? [row()]);
  const count = jest.fn().mockResolvedValue(options.count ?? 1);
  const aggregate = jest.fn().mockResolvedValue({ _sum: { reservedStock: 7 } });
  const { queryRaw, calls } = rawResponder(options);
  const tx = options.tx ?? fakeTx();

  const prisma = {
    product: {
      findMany,
      count,
      aggregate,
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      findUniqueOrThrow: jest.fn(),
      findFirstOrThrow: jest.fn(),
    },
    stockMovement: { findMany: jest.fn(), count: jest.fn() },
    $queryRaw: queryRaw,
    // The real client accepts either a list of queries or a callback.
    $transaction: jest.fn((arg: unknown) =>
      Array.isArray(arg)
        ? Promise.all(arg as Promise<unknown>[])
        : Promise.resolve((arg as (client: FakeTx) => Promise<unknown>)(tx)),
    ),
    $executeRaw: jest.fn(),
  };
  const ledger = { record: jest.fn().mockResolvedValue(undefined) };
  const notifications = { emit: jest.fn().mockResolvedValue(undefined) };
  const stock = {
    adjust: jest.fn().mockImplementation(async (client: FakeTx, _productId: string, delta: number) => {
      const affected = await client.$executeRaw();
      if (affected === 0) throw new Error('neg');
      await ledger.record(client, {
        type: 'ADJUST',
        quantityDelta: delta,
        stockAfter: 10 + delta,
        reasonCode: delta >= 0 ? 'ADMIN_ADJUST_IN' : 'ADMIN_ADJUST_OUT',
      });
      return { availableStock: 10 + delta };
    }),
  };
  const service = new InventoryService(
    prisma as never,
    ledger as never,
    notifications as never,
    stock as never,
    { publish: jest.fn().mockResolvedValue(undefined) } as never,
  );
  return {
    service,
    prisma,
    tx,
    stock,
    findMany,
    count,
    aggregate,
    queryRaw,
    rawCalls: calls,
    ledger,
    notifications,
  };
}

const query = (
  overrides: Partial<ListInventoryQueryDto> = {},
): ListInventoryQueryDto =>
  ({ page: 1, limit: 20, skip: 0, ...overrides }) as ListInventoryQueryDto;

describe('InventoryService.list', () => {
  it('resolves the derived state in SQL and puts it in the where clause', async () => {
    const { service, findMany, count, rawCalls } = setup({
      matchedIds: ['a', 'b'],
    });

    await service.list(query({ state: 'LOW' }));

    // The filter has to be answered by the database, because Prisma cannot
    // compare two columns and an in-memory filter would run after pagination.
    const stateQuery = rawCalls.find((sql) => sql.includes('SELECT id FROM "Product"'));
    expect(stateQuery).toBeDefined();
    expect(stateQuery).toContain('"lowStockThreshold"');
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { deletedAt: null, id: { in: ['a', 'b'] } },
      }),
    );
    expect(count).toHaveBeenCalledWith({
      where: { deletedAt: null, id: { in: ['a', 'b'] } },
    });
  });

  it('keeps meta.total honest instead of counting the unfiltered table', async () => {
    // The defect this locks out: 11 products in the table, 1 of them LOW. Before the
    // fix the page held that one row while meta.total still said 11.
    const { service } = setup({
      matchedIds: ['a'],
      rows: [row({ id: 'a' })],
      count: 1,
    });

    const result = await service.list(query({ state: 'LOW' }));

    expect(result.data).toHaveLength(1);
    expect(result.meta.total).toBe(1);
    expect(result.meta.totalPages).toBe(1);
  });

  it('never drops a returned row in memory: what SQL matched is what the page shows', async () => {
    // A row whose own computed state disagrees with the request cannot happen
    // against the real database, but it proves no post-filter survives here.
    const { service } = setup({
      matchedIds: ['a', 'b'],
      rows: [row({ id: 'a' }), row({ id: 'b', availableStock: 100 })],
      count: 2,
    });

    const result = await service.list(query({ state: 'LOW' }));

    expect(result.data.map((r) => r.id)).toEqual(['a', 'b']);
    expect(result.meta.total).toBe(2);
    expect(result.data[1].stockState).toBe('SAFE');
  });

  it('honours an explicit status together with the state filter', async () => {
    const { service, findMany } = setup({ matchedIds: ['a'] });

    await service.list(query({ state: 'LOW', status: ProductStatus.ARCHIVED }));

    // Silently replacing the caller's status with `not: DRAFT` made an archived
    // product show up under LOW, which it can never be.
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          deletedAt: null,
          status: ProductStatus.ARCHIVED,
          id: { in: ['a'] },
        },
      }),
    );
  });

  it('searches and counts with the same where clause', async () => {
    const { service, findMany, count } = setup();

    await service.list(query({ q: 'pana', category: 'pain-relievers' }));

    const [args] = findMany.mock.calls[0] as [{ where: Record<string, unknown> }];
    expect(args.where.category).toEqual({ slug: 'pain-relievers' });
    expect(args.where.OR).toEqual([
      { sku: { contains: 'pana', mode: 'insensitive' } },
      { nameEn: { contains: 'pana', mode: 'insensitive' } },
      { nameAr: { contains: 'pana', mode: 'insensitive' } },
    ]);
    // A total from a different where clause than the rows is the pagination bug.
    expect(count).toHaveBeenCalledWith({ where: args.where });
  });

  it('does not run a state query at all when no state was asked for', async () => {
    const { service, findMany, rawCalls } = setup();

    await service.list(query({ status: ProductStatus.LIVE }));

    expect(
      rawCalls.filter((sql) => sql.includes('SELECT id FROM "Product"')),
    ).toEqual([]);
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { deletedAt: null, status: ProductStatus.LIVE },
      }),
    );
  });

  it('shows the emptiest products first when the caller asks for LOW', async () => {
    const { service, findMany } = setup({ matchedIds: ['a'] });

    await service.list(query({ state: 'LOW' }));
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({ orderBy: { availableStock: 'asc' } }),
    );

    findMany.mockClear();
    await service.list(query({ state: 'OUT' }));
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({ orderBy: { availableStock: 'desc' } }),
    );
  });

  it('sorts by the column the caller names, in the direction it names', async () => {
    const { service, findMany } = setup();

    await service.list(query({ sortBy: 'nameEn', order: 'asc' }));

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({ orderBy: { nameEn: 'asc' } }),
    );
  });

  it('reports the state it computed, not a column that was stored', async () => {
    const { service } = setup({
      rows: [row({ availableStock: 8, lowStockThreshold: 10 })],
      count: 1,
    });

    const result = await service.list(query());

    expect(result.data[0].stockState).toBe('LOW');
    expect(Object.keys(result.data[0]).sort()).toEqual(
      [
        'availableStock',
        'basePriceCents',
        'category',
        'id',
        'lastMovement',
        'lowStockThreshold',
        'nameAr',
        'nameEn',
        'reservedStock',
        'sku',
        'slug',
        'status',
        'stockState',
        'totalStock',
      ].sort(),
    );
  });

  it('carries the category and price the table renders', async () => {
    const { service } = setup();

    const result = await service.list(query());

    expect(result.data[0].category).toEqual({
      slug: 'pain-relievers',
      nameAr: 'مسكنات الألم',
    });
    expect(result.data[0].basePriceCents).toBe(4200);
    expect(result.data[0].slug).toBe('paracetamol-500');
  });

  it('attaches the newest ledger movement to every row in one query', async () => {
    const { service, rawCalls } = setup({
      rows: [row({ id: 'a' }), row({ id: 'b' })],
      movements: [
        movementRow('a', { reasonCode: 'SALE', quantityDelta: -3, stockAfter: 5 }),
        movementRow('b', { stockAfter: 40 }),
      ],
    });

    const result = await service.list(query());

    expect(result.data[0].lastMovement).toEqual({
      at: '2026-11-08T09:30:00.000Z',
      reasonCode: 'SALE',
      quantityDelta: -3,
      stockAfter: 5,
    });
    expect(result.data[1].lastMovement?.stockAfter).toBe(40);
    // Whole page, one statement: doing it per row would be an N+1.
    expect(
      rawCalls.filter((sql) => sql.includes('FROM "StockMovement"')),
    ).toHaveLength(1);
  });

  it('says a product has no movement instead of inventing a date', async () => {
    const { service } = setup({ rows: [row()], movements: [] });

    const result = await service.list(query());

    expect(result.data[0].lastMovement).toBeNull();
  });

  it('asks no movement query for an empty page', async () => {
    const { service, rawCalls } = setup({ rows: [], count: 0 });

    const result = await service.list(query());

    expect(result.data).toEqual([]);
    expect(
      rawCalls.filter((sql) => sql.includes('FROM "StockMovement"')),
    ).toEqual([]);
  });
});

describe('InventoryService.summary', () => {
  it('counts the alerts in SQL over LIVE products and prices the shelf', async () => {
    const { service, count, aggregate } = setup({
      summary: { units: 120, available: 100, valueCents: 500_000n, out: 3, low: 7 },
    });

    const result = await service.summary();

    expect(count).toHaveBeenCalledWith({
      where: { status: 'LIVE', deletedAt: null },
    });
    // Reserved units are summed over the LIVE catalogue too: counting a draft's
    // reservations would put stock on the shelf that customers can never buy.
    expect(aggregate).toHaveBeenCalledWith({
      where: { status: 'LIVE', deletedAt: null },
      _sum: { reservedStock: true },
    });
    expect(result).toEqual({
      totalSkus: 1,
      outOfStock: 3,
      lowStock: 7,
      reservedUnits: 7,
      totalUnits: 120,
      availableUnits: 100,
      stockValueCents: 500_000,
    });
  });

  it('hands over piastres as a plain number, never a BigInt', async () => {
    const { service } = setup({ summary: { valueCents: 9_007_199_254_740_991n } });

    const result = await service.summary();

    expect(typeof result.stockValueCents).toBe('number');
  });

  it('treats a null reserved sum as zero instead of NaN', async () => {
    const { service, aggregate } = setup();
    aggregate.mockResolvedValue({ _sum: { reservedStock: null } });

    // An empty table answers SUM with NULL; the KPI must still be a number.
    await expect(service.summary()).resolves.toEqual({
      totalSkus: 1,
      outOfStock: 0,
      lowStock: 0,
      reservedUnits: 0,
      totalUnits: 0,
      availableUnits: 0,
      stockValueCents: 0,
    });
  });
});

describe('InventoryService.adjust', () => {
  const adjust = (overrides: Partial<AdjustStockDto> = {}): AdjustStockDto =>
    ({ productId: 'p1', delta: 4, ...overrides }) as AdjustStockDto;

  it('dryRun reads the product and answers without opening a transaction', async () => {
    const { service, prisma, ledger } = setup();
    prisma.product.findFirst.mockResolvedValue(
      row({ availableStock: 6, totalStock: 6 }),
    );

    const result = await service.adjust(
      adjust({ delta: -2, dryRun: true }),
      'admin-1',
    );

    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(ledger.record).not.toHaveBeenCalled();
    expect(result.availableStock).toBe(4);
    // 6/5 is SAFE, the projected 4/5 is LOW: the state must come from the stock
    // the adjustment *would* leave, not from the stock the row holds now.
    expect(result.stockState).toBe('LOW');
  });

  it('answers the columns the inventory table needs, category included', async () => {
    const { service, prisma } = setup();
    prisma.product.findFirst.mockResolvedValue(row());

    const result = await service.adjust(adjust({ delta: 1, dryRun: true }), 'a1');

    expect(result.category).toEqual({
      slug: 'pain-relievers',
      nameAr: 'مسكنات الألم',
    });
    expect(result.basePriceCents).toBe(4200);
  });

  it('refuses a dryRun that would empty the shelf past zero, before touching anything', async () => {
    const { service, prisma } = setup();
    prisma.product.findFirst.mockResolvedValue(
      row({ availableStock: 3, totalStock: 3 }),
    );

    await expect(
      service.adjust(adjust({ delta: -4, dryRun: true }), 'admin-1'),
    ).rejects.toMatchObject({
      code: 'STOCK_ADJUSTMENT_NEGATIVE',
    });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('answers 404 when a dryRun names a product that does not exist', async () => {
    const { service, prisma } = setup();
    prisma.product.findFirst.mockResolvedValue(null);

    await expect(
      service.adjust(adjust({ delta: 4, dryRun: true }), 'admin-1'),
    ).rejects.toThrow('Product not found');
  });

  it('answers 404 for an unknown product instead of reporting a negative adjustment', async () => {
    // The conditional UPDATE matches no row for a product that is not there, so
    // the reason the count came back zero has to be looked up before guessing.
    const { service, ledger } = setup({
      tx: fakeTx({
        $executeRaw: jest.fn().mockResolvedValue(0),
        product: {
          findUnique: jest.fn().mockResolvedValue(null),
          findFirst: jest.fn().mockResolvedValue(null),
          findUniqueOrThrow: jest.fn(),
          findFirstOrThrow: jest.fn(),
        },
      }),
    });

    await expect(
      service.adjust(adjust({ delta: 4 }), 'admin-1'),
    ).rejects.toThrow('Product not found');
    expect(ledger.record).not.toHaveBeenCalled();
  });

  it('applies the delta relatively and ledgers what the shelf became', async () => {
    const { service, ledger, notifications } = setup({
      tx: fakeTx({
        product: {
          findUnique: jest.fn().mockResolvedValue(null),
          findFirst: jest.fn().mockResolvedValue(null),
          findUniqueOrThrow: jest.fn(),
          findFirstOrThrow: jest
            .fn()
            .mockResolvedValue(row({ availableStock: 14, totalStock: 14 })),
        },
      }),
    });

    const result = await service.adjust(
      adjust({ delta: 12, note: 'opening count' }),
      'admin-1',
    );

    expect(result.availableStock).toBe(14);
    expect(ledger.record).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        type: 'ADJUST',
        quantityDelta: 12,
        reasonCode: 'ADMIN_ADJUST_IN',
      }),
    );
    // A restock is not an alert.
    expect(notifications.emit).not.toHaveBeenCalled();
  });

  it('raises the low-stock alert a real downward adjustment just caused', async () => {
    const { service, notifications } = setup({
      tx: fakeTx({
        product: {
          findUnique: jest.fn().mockResolvedValue(null),
          findFirst: jest.fn().mockResolvedValue(null),
          findUniqueOrThrow: jest.fn(),
          findFirstOrThrow: jest
            .fn()
            .mockResolvedValue(row({ availableStock: 4, totalStock: 4 })),
        },
      }),
    });

    await service.adjust(adjust({ delta: -4 }), 'admin-1');

    expect(notifications.emit).toHaveBeenCalledWith('LOW_STOCK', {
      productId: 'p1',
      sku: 'EXR-1',
      productName: 'Toy',
      availableStock: 4,
      lowStockThreshold: 5,
    });
  });

  it('never alerts for a dry run, which changed nothing', async () => {
    const { service, prisma, notifications } = setup();
    prisma.product.findFirst.mockResolvedValue(
      row({ availableStock: 6, totalStock: 6 }),
    );

    await service.adjust(adjust({ delta: -2, dryRun: true }), 'admin-1');

    expect(notifications.emit).not.toHaveBeenCalled();
  });

  it('turns a zero-count conditional update into the negative-stock error', async () => {
    const { service, ledger } = setup({
      tx: fakeTx({
        $executeRaw: jest.fn().mockResolvedValue(0),
        product: {
          findUnique: jest
            .fn()
            .mockResolvedValue(row({ availableStock: 2, totalStock: 2 })),
          findFirst: jest
            .fn()
            .mockResolvedValue(row({ availableStock: 2, totalStock: 2 })),
          findUniqueOrThrow: jest.fn(),
          findFirstOrThrow: jest.fn(),
        },
      }),
    });

    await expect(
      service.adjust(adjust({ delta: -5 }), 'admin-1'),
    ).rejects.toMatchObject({
      code: 'STOCK_ADJUSTMENT_NEGATIVE',
    });
    expect(ledger.record).not.toHaveBeenCalled();
  });
});
