/**
 * QA-0008: 20 parallel reserves against the last unit.
 * Skips unless TEST_DATABASE_URL names a database containing "test" and REDIS_URL is set.
 */
import { PrismaClient } from '@prisma/client';
import { InsufficientStockException } from '../../common/exceptions/insufficient-stock.exception.js';
import { liveStackSkipReason } from './stock-concurrency-gate.js';
import { StockLedgerService } from './stock-ledger.service.js';
import { StockReservationService } from './stock-reservation.service.js';

const OK_URL = 'postgresql://exir:exir@localhost:55432/exir_test';

describe('QA-0008 stock concurrency skip gate', () => {
  it('names a missing test database and a missing REDIS_URL', () => {
    const reason = liveStackSkipReason({});
    expect(reason).toMatch(/TEST_DATABASE_URL is unset or does not contain "test"/);
    expect(reason).toMatch(/REDIS_URL is missing/);
  });

  it('skips a database whose name lacks "test" even when Redis is set', () => {
    const reason = liveStackSkipReason({
      TEST_DATABASE_URL: 'postgresql://exir:exir@localhost:5432/postgres',
      REDIS_URL: 'redis://localhost:56379',
    });
    expect(reason).toMatch(/does not contain "test"/);
    expect(reason).not.toMatch(/REDIS_URL is missing/);
  });

  it('skips when REDIS_URL is blank', () => {
    const reason = liveStackSkipReason({ TEST_DATABASE_URL: OK_URL, REDIS_URL: '   ' });
    expect(reason).toMatch(/REDIS_URL is missing/);
    expect(reason).not.toMatch(/does not contain "test"/);
  });

  it('allows exir_test plus Redis', () => {
    expect(
      liveStackSkipReason({ TEST_DATABASE_URL: OK_URL, REDIS_URL: 'redis://localhost:56379' }),
    ).toBeNull();
  });

  it('rejects an unparseable TEST_DATABASE_URL', () => {
    expect(
      liveStackSkipReason({
        TEST_DATABASE_URL: 'not a url',
        REDIS_URL: 'redis://localhost:56379',
      }),
    ).toMatch(/not a valid connection string/);
  });
});

const skipReason = liveStackSkipReason();
const describeLive = skipReason ? describe.skip : describe;

describeLive(
  skipReason
    ? `QA-0008 20-parallel stock reserve [SKIP: ${skipReason}]`
    : 'QA-0008 20-parallel stock reserve',
  () => {
    let prisma: PrismaClient;
    let categoryId: string;
    let productId: string;
    const service = new StockReservationService(new StockLedgerService());

    beforeAll(async () => {
      const url = process.env.TEST_DATABASE_URL!;
      const pooled = new URL(url);
      if (!pooled.searchParams.has('connection_limit')) {
        pooled.searchParams.set('connection_limit', '25');
      }
      const dbUrl = pooled.toString();
      process.env.DIRECT_URL = dbUrl;
      prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
      await prisma.$connect();

      const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const category = await prisma.category.create({
        data: { nameEn: 'QA-0008', nameAr: 'مخزون', slug: `qa-0008-${stamp}` },
      });
      categoryId = category.id;
      const product = await prisma.product.create({
        data: {
          sku: `QA0008-${stamp}`,
          nameEn: 'Last unit',
          nameAr: 'آخر وحدة',
          slug: `qa-0008-unit-${stamp}`,
          basePriceCents: 1000,
          status: 'LIVE',
          categoryId,
          totalStock: 1,
          availableStock: 1,
          reservedStock: 0,
        },
      });
      productId = product.id;
    }, 60_000);

    afterAll(async () => {
      if (!prisma) return;
      if (productId) {
        await prisma.stockMovement.deleteMany({ where: { productId } }).catch(() => undefined);
        await prisma.product.deleteMany({ where: { id: productId } }).catch(() => undefined);
      }
      if (categoryId) {
        await prisma.category.deleteMany({ where: { id: categoryId } }).catch(() => undefined);
      }
      await prisma.$disconnect();
    });

    it('lets only 1 of 20 parallel reserves take the last unit and never goes negative', async () => {
      const parallel = 20;
      const results = await Promise.all(
        Array.from({ length: parallel }, () =>
          prisma
            .$transaction(
              (tx) =>
                service.reserve(tx, [{ productId, quantity: 1, name: 'QA-0008 last unit' }]),
              { timeout: 30_000, maxWait: 30_000 },
            )
            .then(
              () => 'ok' as const,
              (err: unknown) => {
                if (err instanceof InsufficientStockException) return 'short' as const;
                throw err;
              },
            ),
        ),
      );

      const wins = results.filter((result) => result === 'ok').length;
      const losses = results.filter((result) => result === 'short').length;
      expect(wins).toBe(1);
      expect(losses).toBe(parallel - 1);

      const row = await prisma.product.findUniqueOrThrow({ where: { id: productId } });
      expect(row.availableStock).toBe(0);
      expect(row.reservedStock).toBe(1);
      expect(row.totalStock).toBe(1);
      expect(row.availableStock).toBeGreaterThanOrEqual(0);
      expect(row.reservedStock).toBeGreaterThanOrEqual(0);

      const movements = await prisma.stockMovement.count({ where: { productId } });
      expect(movements).toBe(1);
    }, 60_000);
  },
);
