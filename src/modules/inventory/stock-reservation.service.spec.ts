import { StockChangeType } from '@prisma/client';
import { StockReservationService, type StockLine } from './stock-reservation.service.js';
import { InsufficientStockException } from '../../common/exceptions/insufficient-stock.exception.js';
import { ReasonCodes } from './constants/reason-codes.js';

interface CapturedQuery {
  text: string;
  values: unknown[];
}

interface Options {
  /** Rows matched per statement; a number applies to all, an array per call. */
  affected?: number | number[];
  availableStock?: number;
}

function setup(options: Options = {}) {
  const queries: CapturedQuery[] = [];
  let call = 0;
  const ledger = { record: jest.fn().mockResolvedValue(undefined) };
  const stockAfter = options.availableStock ?? 3;

  const runUpdate = (...args: unknown[]) => {
    const [strings, ...values] = args as [TemplateStringsArray, ...unknown[]];
    queries.push({ text: strings.join('?'), values });
    const affected =
      typeof options.affected === 'number'
        ? options.affected
        : (options.affected ?? [1])[
            Math.min(call++, (options.affected ?? [1]).length - 1)
          ];
    if (affected === 0) return Promise.resolve([]);
    return Promise.resolve([{ availableStock: stockAfter }]);
  };

  const tx = {
    $executeRaw: jest.fn(runUpdate),
    $queryRaw: jest.fn(runUpdate),
    product: {
      findUnique: jest
        .fn()
        .mockResolvedValue({ nameEn: 'Toy', availableStock: stockAfter, status: 'LIVE' }),
      findFirst: jest
        .fn()
        .mockResolvedValue({ nameEn: 'Toy', availableStock: stockAfter, status: 'LIVE' }),
      findMany: jest.fn().mockResolvedValue([{ id: 'p1', availableStock: 7 }]),
    },
  };

  const service = new StockReservationService(ledger as never);
  return { service, tx, queries, ledger };
}

const line = (overrides: Partial<StockLine> = {}): StockLine => ({
  productId: 'p1',
  quantity: 2,
  name: 'Toy (EXR-1)',
  ...overrides,
});

describe('StockReservationService', () => {
  it('reserves with a conditional relative UPDATE, never a read-modify-write', async () => {
    const { service, tx, queries } = setup();
    await service.reserve(tx as never, [line()]);

    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
    const sql = queries[0].text;
    // Relative arithmetic keeps concurrent writers safe.
    expect(sql).toContain('"availableStock" = "availableStock" -');
    expect(sql).toContain('"reservedStock"  = "reservedStock"  +');
    expect(sql).toContain('"updatedAt"');
    // The guard is what prevents overselling: the row only matches while stock lasts.
    expect(sql).toContain('AND "availableStock" >=');
    expect(sql).toContain(`AND "status" = 'LIVE'`);
    expect(queries[0].values).toContain(2);
    expect(queries[0].values).toContain('p1');
  });

  it('appends a RESERVE ledger row for the negative delta it just applied', async () => {
    const { service, tx, ledger } = setup();
    await service.reserve(tx as never, [line()], { orderId: 'order-1', userId: 'user-1' });

    expect(ledger.record).toHaveBeenCalledTimes(1);
    const [txArg, payload] = ledger.record.mock.calls[0];
    expect(txArg).toBe(tx);
    expect(payload).toMatchObject({
      productId: 'p1',
      type: StockChangeType.RESERVE,
      quantityDelta: -2,
      reasonCode: ReasonCodes.CHECKOUT_RESERVE,
      orderId: 'order-1',
      refType: 'Order',
      refId: 'order-1',
    });
    // stockAfter is read back after the update, not guessed from the request.
    expect(payload.stockAfter).toBe(3);
  });

  it('throws instead of overselling when the guard matches no row', async () => {
    const { service, tx, ledger } = setup({ affected: 0, availableStock: 1 });
    await expect(service.reserve(tx as never, [line({ quantity: 5 })])).rejects.toBeInstanceOf(
      InsufficientStockException,
    );
    // No ledger entry may claim a reservation that never happened.
    expect(ledger.record).not.toHaveBeenCalled();
  });

  it('normalizes lines: merges duplicates and sorts by productId', () => {
    const { service } = setup();
    const normalized = service.normalizeLines([
      line({ productId: 'b', quantity: 1 }),
      line({ productId: 'a', quantity: 2 }),
      line({ productId: 'b', quantity: 3 }),
    ]);
    expect(normalized.map((l) => l.productId)).toEqual(['a', 'b']);
    expect(normalized.find((l) => l.productId === 'b')?.quantity).toBe(4);
  });

  it('stops the batch at the first shortage so no partial reservation survives', async () => {
    const { service, tx, queries, ledger } = setup({ affected: [1, 0] });
    await expect(
      service.reserve(tx as never, [line(), line({ productId: 'p2', quantity: 4 })]),    ).rejects.toBeInstanceOf(InsufficientStockException);
    expect(queries).toHaveLength(2);
    // Only the successful first line was booked; nothing is recorded for p2.
    expect(ledger.record).toHaveBeenCalledTimes(1);
    expect(ledger.record.mock.calls[0][1].productId).toBe('p1');
  });

  it('guards release and dispatch against more than what is reserved', async () => {
    const { service, tx, queries } = setup();
    await service.release(tx as never, [line({ quantity: 3 })]);
    expect(queries[0].text).toContain('AND "reservedStock" >=');
    expect(queries[0].text).toContain('"availableStock" = "availableStock" +');

    queries.length = 0;
    await service.dispatch(tx as never, [line({ quantity: 3 })]);
    expect(queries[0].text).toContain('AND "reservedStock" >=');
  });

  it('dispatch moves reserved -> sold without mutating availableStock column', async () => {
    const { service, tx, queries, ledger } = setup();
    await service.dispatch(tx as never, [line()]);
    const sql = queries[0].text;
    expect(sql).toContain('"reservedStock" = "reservedStock" -');
    expect(sql).toContain('"totalStock"    = "totalStock"    -');
    expect(sql).not.toContain('"availableStock" =');
    expect(ledger.record.mock.calls[0][1]).toMatchObject({
      type: StockChangeType.DISPATCH,
      quantityDelta: 0,
      reasonCode: ReasonCodes.ORDER_DISPATCH,
    });
  });

  it('returns refunded units to both available and total stock', async () => {
    const { service, tx, queries, ledger } = setup();
    await service.returnToStock(tx as never, [line()], { orderId: 'order-1' });
    const sql = queries[0].text;
    expect(sql).toContain('"availableStock" = "availableStock" +');
    expect(sql).toContain('"totalStock"     = "totalStock"     +');
    expect(sql).toContain('AND "soldCount" >=');
    expect(ledger.record.mock.calls[0][1]).toMatchObject({
      type: StockChangeType.RETURN,
      quantityDelta: 2,
      reasonCode: ReasonCodes.ORDER_RETURN,
    });
  });

  it('QA-0057: refuses returnToStock when soldCount would go negative', async () => {
    const { service, tx, ledger } = setup({ affected: 0 });
    await expect(service.returnToStock(tx as never, [line()])).rejects.toBeInstanceOf(
      InsufficientStockException,
    );
    expect(ledger.record).not.toHaveBeenCalled();
  });

  it('fails loudly when a release/dispatch guard does not match', async () => {
    const { service, tx, ledger } = setup({ affected: 0 });
    await expect(service.release(tx as never, [line()])).rejects.toBeInstanceOf(
      InsufficientStockException,
    );
    await expect(service.dispatch(tx as never, [line()])).rejects.toBeInstanceOf(
      InsufficientStockException,
    );
    expect(ledger.record).not.toHaveBeenCalled();
  });

  it('writes one statement and one ledger row per line, in order', async () => {
    const { service, tx, queries, ledger } = setup({ affected: 1 });
    await service.reserve(tx as never, [line(), line({ productId: 'p2', quantity: 1 })]);
    expect(queries).toHaveLength(2);
    expect(queries[1].values).toContain('p2');
    expect(ledger.record).toHaveBeenCalledTimes(2);
    expect(ledger.record.mock.calls[1][1].productId).toBe('p2');
  });

  it('skips the database entirely when asked for no products', async () => {
    const { service, tx } = setup();
    const map = await service.availableMap(tx as never, []);
    expect(map.size).toBe(0);
    expect(tx.product.findMany).not.toHaveBeenCalled();
  });

  it('reads available stock for a whole batch in one query', async () => {
    const { service, tx } = setup();
    const map = await service.availableMap(tx as never, ['p1']);
    expect(map.get('p1')).toBe(7);
    expect(tx.product.findMany).toHaveBeenCalledTimes(1);
  });
});
