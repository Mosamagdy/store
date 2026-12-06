import { OfferUsageService } from './offer-usage.service.js';
import { AppException } from '../../common/exceptions/app.exception.js';
import { ErrorCodes } from '../../common/exceptions/error-codes.js';

interface Options {
  /** Rows matched by the CAS UPDATE; 0 means exhausted. */
  affected?: number | number[];
}

function setup(options: Options = {}) {
  const queries: Array<{ text: string; values: unknown[] }> = [];
  let call = 0;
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
    return Promise.resolve([{ id: values[0], usedCount: 1 }]);
  };

  const tx = {
    $queryRaw: jest.fn(runUpdate),
    $executeRaw: jest.fn(runUpdate),
    offerRedemption: {
      create: jest.fn().mockResolvedValue({ id: 'or-1' }),
      findMany: jest.fn().mockResolvedValue([]),
      updateMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
  };

  const service = new OfferUsageService();
  return { service, tx, queries };
}

describe('OfferUsageService', () => {
  it('consumes with conditional usedCount < maxUses CAS (never read-modify-write)', async () => {
    const { service, tx, queries } = setup({ affected: 1 });

    await service.consume(tx as never, {
      orderId: 'order-1',
      offerIds: ['offer-a'],
    });

    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
    const sql = queries[0].text;
    expect(sql).toContain('"usedCount" = "usedCount" +');
    expect(sql).toContain('"maxUses" IS NULL OR "usedCount" < "maxUses"');
    expect(tx.offerRedemption.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        offerId: 'offer-a',
        orderId: 'order-1',
        released: false,
      }),
    });
  });

  it('throws when the CAS matches zero rows (offer exhausted)', async () => {
    const { service, tx } = setup({ affected: 0 });

    await expect(
      service.consume(tx as never, { orderId: 'order-1', offerIds: ['offer-a'] }),
    ).rejects.toBeInstanceOf(AppException);

    await expect(
      service.consume(tx as never, { orderId: 'order-1', offerIds: ['offer-a'] }),
    ).rejects.toMatchObject({ code: ErrorCodes.OFFER_LIMIT_REACHED });
    expect(tx.offerRedemption.create).not.toHaveBeenCalled();
  });

  it('decrements usedCount on release and marks redemption rows released', async () => {
    const { service, tx, queries } = setup();
    tx.offerRedemption.findMany.mockResolvedValue([
      { id: 'or-1', offerId: 'offer-a', released: false },
    ]);
    tx.offerRedemption.updateMany.mockResolvedValue({ count: 1 });

    await service.release(tx as never, 'order-1');

    expect(tx.offerRedemption.findMany).toHaveBeenCalledWith({
      where: { orderId: 'order-1', released: false },
      select: { id: true, offerId: true },
    });
    const dec = queries.find((q) => q.text.includes('"usedCount" = "usedCount" -'));
    expect(dec).toBeDefined();
    expect(dec!.text).toContain('"usedCount" > 0');
    expect(tx.offerRedemption.updateMany).toHaveBeenCalledWith({
      where: { orderId: 'order-1', released: false },
      data: { released: true },
    });
  });

  it('is a no-op when there are no active offer redemptions to release', async () => {
    const { service, tx } = setup();
    tx.offerRedemption.findMany.mockResolvedValue([]);

    await service.release(tx as never, 'order-1');

    expect(tx.$queryRaw).not.toHaveBeenCalled();
    expect(tx.offerRedemption.updateMany).not.toHaveBeenCalled();
  });
});
