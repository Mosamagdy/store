import { createRequire } from 'node:module';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';

const require = createRequire(join(process.cwd(), 'backend', 'package.json'));
const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient();

const coupon = await p.coupon.findFirst({ where: { code: 'R3ONCE' } });
await p.couponRedemption.deleteMany({ where: { couponId: coupon.id } });

const errs = [];
await Promise.all(
  Array.from({ length: 10 }, async (_, i) => {
    try {
      await p.$transaction(
        async (tx) => {
          const locked = await tx.$queryRaw`
            SELECT id, "usageLimit" FROM "Coupon" WHERE id = ${coupon.id}::uuid FOR UPDATE
          `;
          const used = await tx.couponRedemption.count({
            where: { couponId: coupon.id, released: false },
          });
          if (used >= (locked[0].usageLimit ?? 999)) {
            const err = new Error('LIMIT');
            err.code = 'LIMIT';
            throw err;
          }
          const order = await tx.order.create({
            data: {
              orderNumber: `DBG-${Date.now()}-${i}-${randomUUID().slice(0, 4)}`,
              status: 'AWAITING_PAYMENT',
              paymentMethod: 'COD',
              paymentStatus: 'PENDING',
              subtotalCents: 1000,
              discountTotalCents: 0,
              shippingCents: 0,
              totalCents: 1000,
              currency: 'EGP',
              receiverName: 'x',
              governorate: 'cairo',
              addressSnapshot: {},
              isGuest: true,
              guestEmail: `dbg${i}@exir.test`,
            },
          });
          await tx.couponRedemption.create({
            data: {
              couponId: coupon.id,
              orderId: order.id,
              amountCents: 100,
              guestEmail: `dbg${i}@exir.test`,
            },
          });
        },
        { timeout: 15000 },
      );
      errs.push({ i, ok: true });
    } catch (e) {
      errs.push({
        i,
        ok: false,
        code: e.code,
        name: e.name,
        msg: String(e.message).slice(0, 160),
      });
    }
  }),
);
console.log(JSON.stringify(errs, null, 2));
await p.$disconnect();
