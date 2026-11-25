import { OrderStatus } from '@prisma/client';
import {
  ALLOWED_TRANSITIONS,
  canTransition,
  isTerminal,
  stockEffectFor,
} from './order-state-machine.service.js';

const ALL = Object.values(OrderStatus) as OrderStatus[];

describe('order state machine', () => {
  describe('canTransition', () => {
    it('allows the documented forward edges', () => {
      expect(canTransition(OrderStatus.AWAITING_PAYMENT, OrderStatus.PREPARING)).toBe(true);
      expect(canTransition(OrderStatus.PREPARING, OrderStatus.SHIPPING)).toBe(true);
      expect(canTransition(OrderStatus.SHIPPING, OrderStatus.DELIVERED)).toBe(true);
      expect(canTransition(OrderStatus.DELIVERED, OrderStatus.REFUNDED)).toBe(true);
    });

    it('allows cancellation before delivery from every live state', () => {
      for (const from of [
        OrderStatus.AWAITING_PAYMENT,
        OrderStatus.PREPARING,
        OrderStatus.SHIPPING,
      ] as OrderStatus[]) {
        expect(canTransition(from, OrderStatus.CANCELLED)).toBe(true);
      }
    });

    it('rejects every illegal edge, including skips and self-transitions', () => {
      for (const from of ALL) {
        for (const to of ALL) {
          const expected = ALLOWED_TRANSITIONS[from].includes(to);
          expect(canTransition(from, to)).toBe(expected);
          // A delivered order can never be cancelled, and no state self-loops.
          if (from === to) expect(canTransition(from, to)).toBe(false);
          if (from === OrderStatus.DELIVERED && to === OrderStatus.CANCELLED) {
            expect(canTransition(from, to)).toBe(false);
          }
        }
      }
    });

    it('treats CANCELLED and REFUNDED as terminal (no way back)', () => {
      expect(isTerminal(OrderStatus.CANCELLED)).toBe(true);
      expect(isTerminal(OrderStatus.REFUNDED)).toBe(true);
      expect(isTerminal(OrderStatus.DELIVERED)).toBe(false); // -> REFUNDED
      for (const terminal of [OrderStatus.CANCELLED, OrderStatus.REFUNDED]) {
        for (const to of ALL) {
          expect(canTransition(terminal, to)).toBe(false);
        }
      }
    });
  });

  describe('stockEffectFor', () => {
    it('dispatches reserved stock exactly when the order is confirmed', () => {
      expect(stockEffectFor(OrderStatus.AWAITING_PAYMENT, OrderStatus.PREPARING)).toBe('DISPATCH');
    });

    it('releases (not returns) stock when an unpaid order is cancelled', () => {
      expect(stockEffectFor(OrderStatus.AWAITING_PAYMENT, OrderStatus.CANCELLED)).toBe('RELEASE');
    });

    it('returns stock when an already-dispatched order is cancelled or refunded', () => {
      expect(stockEffectFor(OrderStatus.PREPARING, OrderStatus.CANCELLED)).toBe('RETURN');
      expect(stockEffectFor(OrderStatus.SHIPPING, OrderStatus.CANCELLED)).toBe('RETURN');
      expect(stockEffectFor(OrderStatus.DELIVERED, OrderStatus.REFUNDED)).toBe('RETURN');
    });

    it('does not touch stock for pure fulfilment moves', () => {
      expect(stockEffectFor(OrderStatus.PREPARING, OrderStatus.SHIPPING)).toBe('NONE');
      expect(stockEffectFor(OrderStatus.SHIPPING, OrderStatus.DELIVERED)).toBe('NONE');
    });
  });
});
