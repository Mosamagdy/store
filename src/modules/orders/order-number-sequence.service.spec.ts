import { Logger } from '@nestjs/common';
import {
  OrderNumberSequenceService,
  sequenceIsBehind,
} from './order-number-sequence.service.js';

function setup() {
  const prisma = {
    $queryRaw: jest.fn(),
    $executeRawUnsafe: jest.fn().mockResolvedValue(1),
  };
  const service = new OrderNumberSequenceService(prisma as never);
  return { service, prisma };
}

describe('OrderNumberSequenceService (QA-0023)', () => {
  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('setval when last_value equals the max but is_called is false (next would collide)', async () => {
    const { service, prisma } = setup();
    prisma.$queryRaw
      .mockResolvedValueOnce([{ max_n: 42 }])
      .mockResolvedValueOnce([{ last_value: 42, is_called: false }]);

    const result = await service.ensureAheadOfMax();

    expect(prisma.$executeRawUnsafe).toHaveBeenCalledWith(
      "SELECT setval('order_number_seq', 42, true)",
    );
    expect(result).toEqual({
      maxN: 42,
      lastValue: 42,
      nextValue: 43,
      corrected: true,
    });
  });

  it('does not setval when the next value is already above the max', async () => {
    const { service, prisma } = setup();
    prisma.$queryRaw
      .mockResolvedValueOnce([{ max_n: 10 }])
      .mockResolvedValueOnce([{ last_value: 10, is_called: true }]);

    const result = await service.ensureAheadOfMax();

    expect(prisma.$executeRawUnsafe).not.toHaveBeenCalled();
    expect(result.corrected).toBe(false);
    expect(result.nextValue).toBe(11);
  });

  it('setval when the sequence is behind a restored max (including public EX-seq-suffix)', async () => {
    const { service, prisma } = setup();
    prisma.$queryRaw
      .mockResolvedValueOnce([{ max_n: 100n }])
      .mockResolvedValueOnce([{ last_value: 7n, is_called: true }]);

    const result = await service.ensureAheadOfMax();

    expect(prisma.$executeRawUnsafe).toHaveBeenCalledWith(
      "SELECT setval('order_number_seq', 100, true)",
    );
    expect(result.nextValue).toBe(101);
    expect(result.corrected).toBe(true);
  });

  it('does not setval(0) when there are no orders', async () => {
    const { service, prisma } = setup();
    prisma.$queryRaw
      .mockResolvedValueOnce([{ max_n: 0 }])
      .mockResolvedValueOnce([{ last_value: 1, is_called: false }]);

    const result = await service.ensureAheadOfMax();

    expect(prisma.$executeRawUnsafe).not.toHaveBeenCalled();
    expect(result.corrected).toBe(false);
  });

  it('onModuleInit swallows a missing sequence so boot continues', async () => {
    const { service } = setup();
    const ensure = jest
      .spyOn(service, 'ensureAheadOfMax')
      .mockRejectedValue(new Error('relation order_number_seq does not exist'));

    await expect(service.onModuleInit()).resolves.toBeUndefined();
    expect(ensure).toHaveBeenCalled();
  });

  it('treats next value <= max as behind, and next value > max as safe', () => {
    expect(sequenceIsBehind(10, 10)).toBe(true);
    expect(sequenceIsBehind(10, 11)).toBe(false);
    expect(sequenceIsBehind(0, 0)).toBe(false);
  });
});
