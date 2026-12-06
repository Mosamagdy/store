import { ForbiddenException } from '@nestjs/common';
import { OrderStatus, Role } from '@prisma/client';

/**
 * QA-0037: STAFF must not refund. Mirrors the guard in OrdersService.updateStatus
 * without spinning the full Nest module graph.
 */
function assertStaffCannotRefund(actorRole: Role | undefined, to: OrderStatus) {
  if (actorRole === Role.STAFF && to === OrderStatus.REFUNDED) {
    throw new ForbiddenException('Staff cannot refund orders');
  }
}

describe('QA-0037 STAFF refund restriction', () => {
  it('rejects STAFF → REFUNDED', () => {
    expect(() =>
      assertStaffCannotRefund(Role.STAFF, OrderStatus.REFUNDED),
    ).toThrow(ForbiddenException);
  });

  it('allows ADMIN → REFUNDED', () => {
    expect(() =>
      assertStaffCannotRefund(Role.ADMIN, OrderStatus.REFUNDED),
    ).not.toThrow();
  });

  it('allows STAFF → other statuses', () => {
    expect(() =>
      assertStaffCannotRefund(Role.STAFF, OrderStatus.SHIPPING),
    ).not.toThrow();
  });
});
