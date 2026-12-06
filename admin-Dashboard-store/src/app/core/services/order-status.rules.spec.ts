import { LotStatusEnum } from '../models/enums/lot-status.enum';
import {
  OPEN_ORDER_STATUSES,
  ORDER_STATUSES,
  ORDER_STATUS_LABEL_AR,
  ORDER_STATUS_TONE,
  PAYMENT_STATUS_LABEL_AR,
  orderStatusLabel,
  orderStatusTone,
  paymentStatusLabel,
} from './order-status.rules';

/**
 * The API sends Prisma's enum strings verbatim, and two pages render them. These
 * tests keep the shared vocabulary whole: the bug this file replaced was a table
 * that had no CANCELLED row, so a cancelled order showed as raw SQL vocabulary
 * while the other page showed Arabic.
 */
describe('order-status.rules', () => {
  describe('ORDER_STATUSES', () => {
    it('mirrors enum OrderStatus in prisma/schema.prisma, in pipeline order', () => {
      expect(ORDER_STATUSES).toEqual([
        'AWAITING_PAYMENT',
        'PREPARING',
        'SHIPPING',
        'DELIVERED',
        'CANCELLED',
        'REFUNDED',
      ]);
    });

    it('gives every status both an Arabic label and a tone', () => {
      for (const status of ORDER_STATUSES) {
        expect(ORDER_STATUS_LABEL_AR[status]).toBeTruthy();
        expect(ORDER_STATUS_TONE[status]).toBeTruthy();
        // No label may be the enum itself: that was the original leak.
        expect(ORDER_STATUS_LABEL_AR[status]).not.toBe(status);
      }
    });

    it('tones the pipeline by what it means for the shop', () => {
      expect(orderStatusTone('AWAITING_PAYMENT')).toBe(LotStatusEnum.Low);
      expect(orderStatusTone('SHIPPING')).toBe(LotStatusEnum.Stable);
      expect(orderStatusTone('CANCELLED')).toBe(LotStatusEnum.Critical);
      expect(orderStatusTone('REFUNDED')).toBe(LotStatusEnum.Critical);
    });
  });

  describe('OPEN_ORDER_STATUSES', () => {
    it('counts only what a human still has to act on', () => {
      expect(OPEN_ORDER_STATUSES).toEqual(['AWAITING_PAYMENT', 'PREPARING']);
    });

    it('never treats a closed order as pending work', () => {
      // The dashboard headline used to add CANCELLED rows into "pending", which
      // inflated the number the admin is asked to fix.
      for (const status of ['SHIPPING', 'DELIVERED', 'CANCELLED', 'REFUNDED']) {
        expect(OPEN_ORDER_STATUSES).not.toContain(status);
      }
    });

    it('is a subset of the statuses the API can send', () => {
      for (const status of OPEN_ORDER_STATUSES) {
        expect(ORDER_STATUSES).toContain(status);
      }
    });
  });

  describe('payment status', () => {
    it('translates every value of enum PaymentStatus', () => {
      for (const status of ['PENDING', 'PAID', 'FAILED']) {
        expect(paymentStatusLabel(status)).toBe(PAYMENT_STATUS_LABEL_AR[status]);
        expect(paymentStatusLabel(status)).not.toBe(status);
      }
    });

    it('covers the values the admin endpoints add on top of the column', () => {
      expect(paymentStatusLabel('UNPAID')).toBe('غير مدفوع');
      expect(paymentStatusLabel('REFUNDED')).toBe('تم الاسترجاع');
    });
  });

  describe('unknown values', () => {
    it('shows an unforeseen status instead of renaming it into a lie', () => {
      expect(orderStatusLabel('ARCHIVED_BY_MIGRATION')).toBe('ARCHIVED_BY_MIGRATION');
      expect(paymentStatusLabel('CHARGEBACK')).toBe('CHARGEBACK');
    });

    it('gives an unforeseen status its own neutral tone', () => {
      expect(orderStatusTone('ARCHIVED_BY_MIGRATION')).toBe(LotStatusEnum.Draft);
    });

    it('never returns undefined for a missing value', () => {
      expect(orderStatusLabel('')).toBe('');
      expect(orderStatusTone('')).toBe(LotStatusEnum.Draft);
    });
  });
});
