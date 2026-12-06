import { OrderStatus, Prisma } from '@prisma/client';

export interface FirstOrderIdentity {
  userId?: string | null;
  guestEmail?: string | null;
  guestPhone?: string | null;
}

/**
 * True when the identity has no prior non-cancelled order.
 * Returns `undefined` when identity is missing so firstOrderOnly can fail closed.
 */
export async function computeIsFirstOrder(
  client: Prisma.TransactionClient | { order: { count: (args: unknown) => Promise<number> } },
  identity: FirstOrderIdentity,
): Promise<boolean | undefined> {
  const userId = identity.userId ?? null;
  const guestEmail = identity.guestEmail?.trim().toLowerCase() || null;
  const guestPhone = identity.guestPhone || null;

  if (!userId && !guestEmail && !guestPhone) return undefined;

  const or: Prisma.OrderWhereInput[] = [];
  if (userId) or.push({ userId });
  if (guestEmail) or.push({ guestEmail });
  if (guestPhone) {
    or.push({ guestPhone });
    or.push({ receiverPhone: guestPhone });
  }

  const prior = await client.order.count({
    where: {
      status: { not: OrderStatus.CANCELLED },
      OR: or,
    },
  });
  return prior === 0;
}
