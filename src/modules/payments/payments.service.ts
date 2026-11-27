import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import {
  Prisma,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
} from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AppException } from '../../common/exceptions/app.exception.js';
import { ErrorCodes } from '../../common/exceptions/error-codes.js';
import type { AuthenticatedUser } from '../../common/types/authenticated-user.type.js';
import { OrderStatusService } from '../orders/order-status.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { NotificationEvents } from '../notifications/events.js';
import { AuditService } from '../audit/audit.service.js';
import { TokenService } from '../auth/token.service.js';
import { PaymobClient } from './providers/paymob/paymob.client.js';
import { PaymobProvider } from './providers/paymob/paymob.provider.js';
import { MockPaymentProvider } from './providers/mock/mock-payment.provider.js';
import type {
  PaymentProvider,
  StartPaymentResult,
} from './providers/payment-provider.interface.js';
import { PaymobHmacService } from './providers/paymob/paymob-hmac.service.js';
import {
  PAYMOB_CURRENCY_IDS,
  PAYMOB_SENSITIVE_FIELDS,
  type PaymobTransactionCallback,
  type PaymobTransactionObject,
} from './providers/paymob/paymob.types.js';
import { DomainEventsService } from '../realtime/domain-events.service.js';
import {
  RECONCILE_BATCH_LIMIT,
  RECONCILE_MAX_BATCH,
  RECONCILE_MAX_RUN_MS,
  isReconcileDryRun,
} from './reconcile-policy.js';

export type CreatePaymentOutcome =
  | ({ status: 'STARTED' } & StartPaymentResult & { paymentId: string })
  | { status: 'NOT_STARTED'; provider: 'paymob'; message: string };

export interface WebhookResult {
  handled: boolean;
  reason?: string;
}

/**
 * Guest ownership proof for online payment start/status (never an amount).
 * Prefer high-entropy `accessToken` / `claimToken` (issued once at checkout, stored hashed).
 * Contact proof (orderNumber + email/phone) is guest-only and throttled fail-closed.
 */
export interface GuestPaymentProof {
  /** Alias for claimToken — high-entropy guest order access token. */
  accessToken?: string;
  claimToken?: string;
  orderNumber?: string;
  email?: string;
  phone?: string;
}

/** Order fields a payment decision needs. Amounts are read from here, never from a client. */
const PAYABLE_ORDER_SELECT = {
  id: true,
  orderNumber: true,
  status: true,
  paymentMethod: true,
  paymentStatus: true,
  totalCents: true,
  currency: true,
  expiresAt: true,
  userId: true,
  guestEmail: true,
  guestPhone: true,
  claimTokenId: true,
  receiverPhone: true,
  receiverName: true,
  addressSnapshot: true,
  payments: { select: { id: true, status: true } },
} satisfies Prisma.OrderSelect;

type PayableOrder = Prisma.OrderGetPayload<{
  select: typeof PAYABLE_ORDER_SELECT;
}>;

/** What a resolved callback addresses: one attempt row plus its order. */
interface ResolvedDelivery {
  payment: {
    id: string;
    orderId: string;
    amountCents: number;
    status: PaymentStatus;
    /** Why the row was closed, when it was closed. Read to preserve that history. */
    failureReason: string | null;
    provider: string;
  };
  order: PayableOrder;
}

/**
 * Owns online payment attempts and provider reconciliation.
 *
 * Hard rules enforced here:
 *  - The callback HMAC over the documented field values is the only trusted
 *    entry gate; the browser redirect carries zero authority.
 *  - Amount and currency are re-checked against the server-side order total.
 *  - Confirmation is a compare-and-set on an unpaid order, and each provider
 *    transaction id is stored under a unique constraint, so neither a duplicate
 *    delivery nor two simultaneous deliveries can confirm twice.
 *  - The gateway is only ever called OUTSIDE a database transaction: the hosted
 *    call can take seconds, while a transaction holds one of a very few pooler
 *    connections and Prisma aborts an interactive transaction that outlives its
 *    budget with P2028 — which would lose a payment row that was really created.
 *  - Status changes go through OrderStatusService, never direct writes.
 */
@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly status: OrderStatusService,
    private readonly provider: PaymobProvider,
    private readonly mockProvider: MockPaymentProvider,
    private readonly hmac: PaymobHmacService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
    private readonly tokens: TokenService,
    private readonly paymobClient: PaymobClient,
    private readonly events: DomainEventsService,
  ) {}

  /**
   * Polls stale PENDING Paymob attempts (webhook may have been missed).
   * Invoked by a cron with a Redis lock — safe to skip when the provider is down.
   *
   * QA-0009: `RECONCILE_DRY_RUN` defaults to true outside production and false in
   * production. Settlement comes only from the secret-key intention GET
   * (`fetchIntention`), never from an unsigned webhook body, and is applied by
   * `applyAuthenticatedSettlement` (amount, currency, and order binding).
   * QA-0010: a missing `transactions[]` is tolerated. QA-0029: the batch and
   * the deadline are capped so the cron lock outlives the run.
   */
  async reconcileStaleOnlinePayments(
    opts: { dryRun?: boolean; limit?: number; deadlineMs?: number } = {},
  ): Promise<{ scanned: number; applied: number; wouldApply: number; skipped: number }> {
    const dryRun = opts.dryRun ?? isReconcileDryRun();
    const limit = Math.min(Math.max(opts.limit ?? RECONCILE_BATCH_LIMIT, 1), RECONCILE_MAX_BATCH);
    const deadlineMs = opts.deadlineMs ?? RECONCILE_MAX_RUN_MS;
    const startedAt = Date.now();

    const cutoff = new Date(Date.now() - 10 * 60_000);
    const attempts = await this.prisma.payment.findMany({
      where: {
        status: PaymentStatus.PENDING,
        provider: 'paymob',
        createdAt: { lt: cutoff },
        providerRef: { not: null },
        order: {
          status: OrderStatus.AWAITING_PAYMENT,
          paymentMethod: PaymentMethod.ONLINE,
        },
      },
      select: {
        id: true,
        providerRef: true,
        orderId: true,
        amountCents: true,
        currency: true,
      },
      take: limit,
      orderBy: { createdAt: 'asc' },
    });

    let applied = 0;
    let wouldApply = 0;
    let skipped = 0;
    if (attempts.length === 0) {
      return { scanned: 0, applied, wouldApply, skipped };
    }

    for (const attempt of attempts) {
      if (Date.now() - startedAt > deadlineMs) {
        this.logger.warn(
          `Reconcile deadline reached after ${attempts.indexOf(attempt)}/${attempts.length} attempts`,
        );
        break;
      }
      const ref = attempt.providerRef;
      if (!ref) {
        skipped += 1;
        continue;
      }
      // Authenticated provider API (Authorization: Token secret) — never HMAC
      // and never an unsigned callback body.
      const intention = await this.paymobClient.fetchIntention(ref);
      if (!intention) {
        skipped += 1;
        continue;
      }

      const settled = extractSettledTransaction(intention);
      if (!settled) {
        if (!Array.isArray(intention.transactions)) {
          this.logger.warn(
            `Reconcile: intention ${ref} missing transactions[] and no fallback success shape (QA-0010)`,
          );
        }
        skipped += 1;
        continue;
      }

      if (!settlementBindsToAttempt(intention, settled, attempt)) {
        skipped += 1;
        this.logger.warn(
          `Reconcile: intention ${ref} does not bind to payment ${attempt.id} / order ${attempt.orderId}`,
        );
        continue;
      }

      const paidCents = intFromUnknown(settled.amount_cents);
      const currency = currencyCode(settled.currency);
      const expectedCurrency = attempt.currency.trim().toUpperCase();
      if (
        paidCents === null ||
        paidCents !== attempt.amountCents ||
        (currency !== null && currency !== expectedCurrency)
      ) {
        skipped += 1;
        this.logger.warn(
          `Reconcile: amount/currency mismatch for payment ${attempt.id} (paid=${String(settled.amount_cents)} ${String(settled.currency)})`,
        );
        continue;
      }

      if (dryRun) {
        wouldApply += 1;
        this.logger.log(
          `Reconcile dry-run: would apply txn for payment ${attempt.id} order ${attempt.orderId} amount=${attempt.amountCents}`,
        );
        continue;
      }

      try {
        const outcome = await this.applyAuthenticatedSettlement(attempt, settled, paidCents);
        if (outcome === 'applied') applied += 1;
        else skipped += 1;
      } catch (err) {
        skipped += 1;
        this.logger.warn(
          `Reconcile failed for payment ${attempt.id}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    this.logger.log(
      `Reconcile done dryRun=${dryRun} scanned=${attempts.length} applied=${applied} wouldApply=${wouldApply} skipped=${skipped}`,
    );
    return { scanned: attempts.length, applied, wouldApply, skipped };
  }

  /**
   * Applies a settlement that was read from the authenticated intention GET.
   * The payment row is the one we polled — ids inside the payload cannot
   * redirect the update onto a different attempt.
   */
  private async applyAuthenticatedSettlement(
    attempt: { id: string; orderId: string; amountCents: number; currency: string },
    settled: PaymobTransactionObject,
    paidCents: number,
  ): Promise<'applied' | 'skipped'> {
    const resolved = await this.attachOrder({ id: attempt.id });
    if (!resolved || resolved.order.id !== attempt.orderId) return 'skipped';
    if (resolved.payment.amountCents !== attempt.amountCents) return 'skipped';
    if (resolved.order.totalCents !== paidCents) return 'skipped';
    if (resolved.order.paymentMethod !== PaymentMethod.ONLINE) return 'skipped';

    const result = await this.confirmPayment(
      resolved.order,
      resolved.payment,
      idToString(settled.id),
      paidCents,
      {
        source: 'paymob-intention-reconcile',
        transaction: settled,
      },
    );
    return result.reason === 'PAID' ? 'applied' : 'skipped';
  }

  /**
   * The test double wins only when it is explicitly enabled AND the process is
   * non-production (its own guard); otherwise the real gateway is used. Callback
   * verification is unaffected either way — it stays HMAC-gated.
   */
  private get activeProvider(): PaymentProvider {
    return this.mockProvider.isEnabled() ? this.mockProvider : this.provider;
  }

  /**
   * Starts a payment attempt for the caller's own order.
   *
   * Each call creates a NEW attempt row and supersedes any PENDING one: the
   * abandoned checkout a customer walked away from may still receive a final
   * callback later, and that money has to land on a row of its own instead of
   * being merged into the retry.
   */
  async createPayment(
    orderId: string,
    user?: AuthenticatedUser,
    proof: GuestPaymentProof = {},
  ): Promise<CreatePaymentOutcome> {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      select: PAYABLE_ORDER_SELECT,
    });
    if (!order) throw notFound();
    await this.assertPaymentAccess(order, user, proof);
    const email = user?.email || order.guestEmail || proof.email || '';
    return this.startAttempt(order, email);
  }

  /**
   * Payment state for the storefront to poll. Ownership is enforced the same
   * way as at creation: a foreign order is indistinguishable from a missing one.
   */
  async paymentStatus(
    orderId: string,
    user?: AuthenticatedUser,
    proof: GuestPaymentProof = {},
  ): Promise<Record<string, unknown>> {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      select: {
        id: true,
        orderNumber: true,
        status: true,
        paymentStatus: true,
        paymentMethod: true,
        totalCents: true,
        currency: true,
        expiresAt: true,
        userId: true,
        guestEmail: true,
        guestPhone: true,
        claimTokenId: true,
        receiverPhone: true,
        payments: {
          orderBy: { createdAt: 'asc' as const },
          select: {
            id: true,
            provider: true,
            status: true,
            amountCents: true,
            currency: true,
            providerRef: true,
            paymobOrderId: true,
            paymobTransactionId: true,
            failureReason: true,
            paidAt: true,
            createdAt: true,
          },
        },
      },
    });
    if (!order) throw notFound();
    await this.assertPaymentAccess(order, user, proof);
    const {
      userId: _userId,
      guestEmail: _ge,
      guestPhone: _gp,
      claimTokenId: _ct,
      receiverPhone: _rp,
      ...visible
    } = order;
    return visible;
  }

  /**
   * Authenticated owner/admin OR guest proof (access/claim token; optional contact).
   * Registered orders require JWT owner — contact proof never unlocks them (QA-0055).
   * Failures are always "not found" to avoid order enumeration.
   */
  private async assertPaymentAccess(
    order: {
      id: string;
      orderNumber: string;
      userId: string | null;
      guestEmail: string | null;
      guestPhone?: string | null;
      claimTokenId?: string | null;
      receiverPhone?: string | null;
    },
    user: AuthenticatedUser | undefined,
    proof: GuestPaymentProof,
  ): Promise<void> {
    if (user) {
      if (user.role === 'ADMIN') return;
      if (order.userId && order.userId === user.id) return;
      // Signed-in shopper may continue a guest order that used their email.
      if (!order.userId && user.email && order.guestEmail === user.email) return;
      // Registered order + wrong JWT → generic 404 (never contact proof).
      if (order.userId) throw notFound();
    }

    // Registered orders without matching JWT cannot use guest proofs.
    if (order.userId) throw notFound();

    const rawAccess = (proof.accessToken ?? proof.claimToken)?.trim();
    if (rawAccess) {
      const peek = await this.tokens.peekClaimToken(rawAccess);
      if (peek && peek.orderId === order.id) return;
      throw notFound();
    }

    // Contact proof: guest orders only (userId null). Prefer accessToken above.
    const wantsContact =
      proof.orderNumber?.trim() &&
      (proof.email?.trim() || proof.phone?.trim());
    if (wantsContact) {
      const numberOk =
        proof.orderNumber!.trim().toUpperCase() === order.orderNumber.toUpperCase();
      const emailOk =
        !!proof.email?.trim() &&
        !!order.guestEmail &&
        proof.email.trim().toLowerCase() === order.guestEmail.toLowerCase();
      const phoneRaw = proof.phone?.trim() ?? '';
      const phoneOk =
        !!phoneRaw &&
        [order.guestPhone, order.receiverPhone]
          .filter(Boolean)
          .some((p) => normalizePhone(p!) === normalizePhone(phoneRaw));
      if (numberOk && (emailOk || phoneOk)) return;
    }

    throw notFound();
  }

  private async startAttempt(
    order: PayableOrder,
    email: string,
  ): Promise<CreatePaymentOutcome> {
    if (
      order.paymentMethod !== PaymentMethod.ONLINE ||
      order.status !== OrderStatus.AWAITING_PAYMENT ||
      order.paymentStatus !== PaymentStatus.PENDING
    ) {
      throw new AppException({
        code: ErrorCodes.ORDER_NOT_PAYABLE,
        message: 'Order is not payable online',
      });
    }
    if (order.expiresAt && order.expiresAt.getTime() < Date.now()) {
      throw new AppException({
        code: ErrorCodes.ORDER_EXPIRED,
        message: 'Payment window expired',
      });
    }
    const active = this.activeProvider;
    if (!active.isConfigured()) {
      return {
        status: 'NOT_STARTED',
        provider: 'paymob',
        message:
          'Payment provider is not configured (missing PAYMOB credentials)',
      };
    }

    // Step 1 — reserve the attempt row under the order's row lock.
    const paymentId = await this.reserveAttempt(order);

    // Step 2 — the gateway call, outside every transaction.
    let started: StartPaymentResult;
    try {
      started = await active.startPayment({
        paymentId,
        orderId: order.id,
        orderNumber: order.orderNumber,
        amountCents: order.totalCents,
        currency: order.currency,
        billing: {
          receiverName: order.receiverName,
          email,
          phone: order.receiverPhone,
          address: order.addressSnapshot as Record<string, unknown> | null,
        },
        expiresInSeconds: order.expiresAt
          ? Math.round((order.expiresAt.getTime() - Date.now()) / 1000)
          : null,
      });
    } catch (err) {
      // No intention exists, so the row must not linger as if it might yet be
      // paid: a later callback for it can never arrive.
      await this.prisma.payment.updateMany({
        where: { id: paymentId, status: PaymentStatus.PENDING },
        data: {
          status: PaymentStatus.FAILED,
          failureReason: 'PROVIDER_START_FAILED',
        },
      });
      throw err;
    }

    // Step 3 — record the provider's ids on the attempt.
    await this.prisma.payment.update({
      where: { id: paymentId },
      data: {
        providerRef: started.providerRef,
        paymobOrderId: started.paymobOrderId ?? null,
      },
    });
    await this.audit.log({
      entity: 'Payment',
      entityId: paymentId,
      action: 'CREATE',
      after: {
        orderId: order.id,
        orderNumber: order.orderNumber,
        provider: started.provider,
        amountCents: order.totalCents,
        currency: order.currency,
        providerRef: started.providerRef,
      },
      actorType: 'CUSTOMER',
    });

    return { status: 'STARTED', paymentId, ...started };
  }

  /**
   * Locks the order row, closes any PENDING attempt as SUPERSEDED and inserts the
   * new one — all in one short transaction.
   *
   * The lock is what keeps two simultaneous "pay now" clicks from both leaving a
   * live PENDING attempt: the second transaction cannot read the order until the
   * first has committed, so it supersedes the row the first one just created.
   * A partial unique index would say the same thing more declaratively, but
   * Prisma cannot express one and its migrate diff would then fight the index on
   * every future schema change.
   */
  private async reserveAttempt(order: PayableOrder): Promise<string> {
    return this.prisma.tx(async (tx) => {
      const locked = await tx.$queryRaw<Array<{ id: string }>>(
        // The `Order` identifier is quoted because Prisma's table name is the
        // model name; the parameter stays parameterised.
        Prisma.sql`SELECT "id" FROM "Order" WHERE "id" = ${order.id}::uuid FOR UPDATE`,
      );
      if (locked.length === 0) throw notFound();

      await tx.payment.updateMany({
        where: { orderId: order.id, status: PaymentStatus.PENDING },
        data: {
          status: PaymentStatus.FAILED,
          failureReason: 'SUPERSEDED',
        },
      });

      const created = await tx.payment.create({
        data: {
          orderId: order.id,
          // The row exists before the gateway has answered, so provider ids
          // stay null until the intention comes back.
          provider: this.activeProvider.name,
          amountCents: order.totalCents,
          currency: order.currency,
          status: PaymentStatus.PENDING,
        },
        select: { id: true },
      });
      return created.id;
    });
  }

  /**
   * Processes one Transaction Processed callback. Safe to call repeatedly with
   * the same delivery, and safe to call concurrently.
   *
   * @param signature the `hmac` QUERY parameter, not a body field
   */
  async handlePaymobWebhook(
    signature: string | undefined,
    callback: PaymobTransactionCallback,
  ): Promise<WebhookResult> {
    const obj = (callback?.obj ?? undefined) as PaymobTransactionObject | undefined;
    const verdict = this.hmac.verify(obj, signature);
    if (!verdict.valid) {
      if (verdict.reason === 'SECRET_NOT_CONFIGURED') {
        throw new AppException({
          code: ErrorCodes.PAYMENT_PROVIDER_UNAVAILABLE,
          message: 'Payment webhook is not configured',
          status: HttpStatus.SERVICE_UNAVAILABLE,
        });
      }
      // AppException (not a bare UnauthorizedException) so the global filter
      // keeps the stable PAYMENT_SIGNATURE_INVALID code for clients.
      throw new AppException({
        code: ErrorCodes.PAYMENT_SIGNATURE_INVALID,
        message: 'Invalid payment webhook signature',
        status: HttpStatus.UNAUTHORIZED,
      });
    }
    const transaction = obj as PaymobTransactionObject;
    // One positive line per accepted delivery. Without it "the signature verified
    // and the delivery was a duplicate" and "the signature never even got
    // checked" are indistinguishable on the console, which is exactly the
    // distinction a first live integration needs.
    this.logger.log(
      `Paymob callback signature verified (txn ${idToString(transaction.id) ?? 'n/a'})`,
    );
    return this.applyVerifiedCallback(transaction, callback);
  }

  /** Everything below runs only for a delivery whose signature matched. */
  private async applyVerifiedCallback(
    obj: PaymobTransactionObject,
    callback: PaymobTransactionCallback,
  ): Promise<WebhookResult> {
    const txnId = idToString(obj.id);
    const resolved = await this.resolveDelivery(obj);
    if (!resolved) {
      // Verified, but addressed to nothing we know. Logged rather than acted on:
      // the alternative — a 500 — makes the gateway retry this dead delivery
      // forever.
      this.logger.warn(
        `Paymob callback for unknown payment reference (txn ${txnId ?? 'n/a'})`,
      );
      return { handled: false, reason: 'ORDER_NOT_FOUND' };
    }
    const { payment, order } = resolved;

    if (order.paymentMethod !== PaymentMethod.ONLINE) {
      // Cash orders are settled at the door. Confirming one through this route
      // would flip it to prepaid, invent a payment row that was never started
      // and leave the courier collecting nothing — so the delivery is refused
      // and recorded, with no state touched.
      this.logger.warn(
        `Paymob callback refused for ${order.orderNumber}: order is paid by ${order.paymentMethod}`,
      );
      await this.reject(order, 'PAYMENT_METHOD_MISMATCH', txnId);
      return { handled: false, reason: 'PAYMENT_METHOD_MISMATCH' };
    }

    const raw = sanitizeCallback(callback);
    const success = isTrue(obj.success);
    const pending = isTrue(obj.pending);
    const errored = isTrue(obj.error_occured);
    const reversed = isTrue(obj.is_voided) || isTrue(obj.is_refunded);

    const eventKind = paymobWebhookKind({ success, pending, errored, reversed });
    const txKey = txnId ?? `payment:${payment.id}`;
    const isNewEvent = await this.persistWebhookEvent('paymob', txKey, eventKind, raw);
    if (!isNewEvent) {
      // QA-0053: prior delivery may have flipped PAID then died before PREPARING.
      // Resume the incomplete transition instead of no-oping forever.
      const paidCents = intFromUnknown(obj.amount_cents);
      return this.resumeIncompleteConfirmation(order, payment, txnId, {
        success,
        paidCents,
        raw,
      });
    }

    if (pending && !success) {
      // Explicitly non-final. Do not bind paymobTransactionId (QA-0054) and do
      // not mark FAILED — a later success for the same txn must still apply.
      this.logger.log(
        `Paymob callback is pending (txn ${txnId ?? 'n/a'}); no state changed`,
      );
      return { handled: false, reason: 'PENDING' };
    }

    if (reversed) {
      // A void or refund never rewrites a confirmed payment: what was paid stays
      // paid, and the reversal is recorded for review instead.
      await this.recordReversal(order, payment, txnId, raw, obj);
      return { handled: true, reason: 'REVERSED' };
    }

    if (!success || errored) {
      // Decline is non-final for the transaction id: never bind paymobTransactionId
      // so a later success for the same attempt can still claim it (QA-0054).
      await this.prisma.payment.updateMany({
        where: { id: payment.id, status: PaymentStatus.PENDING },
        data: {
          status: PaymentStatus.FAILED,
          failureReason: 'PROVIDER_REPORTED_FAILURE',
          rawWebhook: raw as Prisma.InputJsonValue,
        },
      });
      return { handled: true, reason: 'PAYMENT_FAILED' };
    }

    // Server-side money check — the callback never overrides the order total.
    const paidCents = intFromUnknown(obj.amount_cents);
    if (paidCents === null) {
      this.logger.error(
        `Paymob callback for ${order.orderNumber} carries an unreadable amount (txn ${txnId ?? 'n/a'})`,
      );
      return { handled: false, reason: 'MALFORMED_AMOUNT' };
    }
    if (
      paidCents !== order.totalCents ||
      paidCents !== payment.amountCents
    ) {
      await this.recordMismatch(order, payment, txnId, paidCents, raw);
      return { handled: false, reason: 'AMOUNT_MISMATCH' };
    }
    const currency = currencyCode(obj.currency);
    if (currency && currency !== order.currency.trim().toUpperCase()) {
      await this.recordMismatch(order, payment, txnId, paidCents, raw, 'CURRENCY_MISMATCH');
      return { handled: false, reason: 'CURRENCY_MISMATCH' };
    }

    return this.confirmPayment(order, payment, txnId, paidCents, raw);
  }

  /**
   * Marks the order and its attempt paid.
   *
   * Two independent idempotency keys protect this:
   *  1. `Payment.paymobTransactionId` is unique, so the same provider
   *     transaction can never be applied twice even if it is delivered twice
   *     concurrently;
   *  2. the order flip is a compare-and-set from PENDING, so two DIFFERENT
   *     transactions for one order cannot both confirm it. The loser is recorded
   *     as a second paid transaction and flagged for manual refund — the money
   *     arrived, so it is never discarded.
   */
  private async confirmPayment(
    order: PayableOrder,
    payment: ResolvedDelivery['payment'],
    txnId: string | null,
    paidCents: number,
    raw: Record<string, unknown>,
  ): Promise<WebhookResult> {
    const outcome = await this.prisma.tx(async (tx) => {
      if (txnId) {
        const seen = await tx.payment.findFirst({
          where: { paymobTransactionId: txnId },
          select: { id: true },
        });
        // Same provider txn on a different attempt is a true duplicate delivery.
        if (seen && seen.id !== payment.id) {
          return { kind: 'DUPLICATE' as const };
        }
      }

      // Only an order that is still unpaid AND still waiting for payment may be
      // confirmed here: a cancelled or shipped order must not be reopened by a
      // late callback, and an already-paid one is handled below.
      const flipped = await tx.order.updateMany({
        where: {
          id: order.id,
          paymentStatus: PaymentStatus.PENDING,
          status: OrderStatus.AWAITING_PAYMENT,
        },
        data: { paymentStatus: PaymentStatus.PAID },
      });

      if (flipped.count === 0) {
        const fresh = await tx.order.findUnique({
          where: { id: order.id },
          select: { paymentStatus: true, status: true },
        });
        if (fresh?.paymentStatus === PaymentStatus.PAID) {
          // Paid twice. Keep the second transaction visible and flag it.
          await tx.payment.create({
            data: {
              orderId: order.id,
              // Whatever provider this order was started with, keep its name on
              // the extra row so reconciliation is not misled.
              provider: payment.provider || 'paymob',
              amountCents: paidCents,
              currency: order.currency,
              status: PaymentStatus.PAID,
              paidAt: new Date(),
              ...(txnId ? { paymobTransactionId: txnId } : {}),
              rawWebhook: raw as Prisma.InputJsonValue,
            },
            select: { id: true },
          });
          return { kind: 'DOUBLE_PAID' as const };
        }
        return { kind: 'NOT_CONFIRMABLE' as const, status: fresh?.status ?? 'UNKNOWN' };
      }

      // The attempt this delivery belongs to, whatever state it is in now. A
      // superseded row is revived to PAID on purpose: the customer did pay on
      // that checkout link, and the money is real.
      const updated = await tx.payment.updateMany({
        where: { id: payment.id },
        data: {
          status: PaymentStatus.PAID,
          paidAt: new Date(),
          failureReason: null,
          ...(txnId ? { paymobTransactionId: txnId } : {}),
          rawWebhook: raw as Prisma.InputJsonValue,
        },
      });
      if (updated.count === 0) {
        // The attempt row vanished (should not happen); the money still needs a
        // row behind the paid order.
        await tx.payment.create({
          data: {
            orderId: order.id,
            provider: payment.provider || 'paymob',
            amountCents: paidCents,
            currency: order.currency,
            status: PaymentStatus.PAID,
            paidAt: new Date(),
            ...(txnId ? { paymobTransactionId: txnId } : {}),
            rawWebhook: raw as Prisma.InputJsonValue,
          },
        });
      }
      return { kind: 'PAID' as const };
    });

    if (outcome.kind === 'DUPLICATE') {
      return { handled: true, reason: 'DUPLICATE' };
    }
    if (outcome.kind === 'DOUBLE_PAID') {
      await this.audit.log({
        entity: 'Payment',
        entityId: order.id,
        action: 'DOUBLE_PAYMENT_REVIEW',
        after: {
          orderId: order.id,
          orderNumber: order.orderNumber,
          transactionId: txnId,
          amountCents: paidCents,
          note: 'Order was already paid; this transaction is a second capture and needs a manual refund',
        },
        actorType: 'SYSTEM',
      });
      this.logger.error(
        `Order ${order.orderNumber} was paid twice (txn ${txnId ?? 'n/a'}) — second capture recorded for manual refund`,
      );
      return { handled: true, reason: 'DOUBLE_PAID' };
    }
    if (outcome.kind === 'NOT_CONFIRMABLE') {
      // QA-0062: money arrived after expiresAt / cancel. Never drop the capture —
      // record it and flag manual refund + notify admin when we cannot prepare.
      return this.handlePaidAfterOrderMoved(
        order,
        payment,
        txnId,
        paidCents,
        raw,
        outcome.status,
      );
    }

    await this.audit.log({
      entity: 'Payment',
      entityId: order.id,
      action: 'UPDATE',
      after: { paymentStatus: 'PAID', amountCents: paidCents, transactionId: txnId },
      actorType: 'SYSTEM',
    });

    if (payment.status === PaymentStatus.FAILED) {
      // Late success on a row that had already been closed (SUPERSEDED by a newer
      // attempt, a failed start, or a failure Paymob reported and then walked
      // back). Confirming it clears `failureReason`, so the state it was found in
      // is written down first — otherwise the abandoned attempt's history would
      // exist only in the gateway's own records.
      await this.audit.log({
        entity: 'Payment',
        entityId: payment.id,
        action: 'PAYMENT_ATTEMPT_REVIVED',
        before: {
          paymentId: payment.id,
          status: payment.status,
          failureReason: payment.failureReason,
        },
        after: {
          paymentId: payment.id,
          status: 'PAID',
          failureReason: null,
          transactionId: txnId,
          orderId: order.id,
          orderNumber: order.orderNumber,
          note: 'A success callback confirmed an attempt that had already been closed',
        },
        actorType: 'SYSTEM',
      });
      this.logger.warn(
        `Paymob revived attempt ${payment.id} on ${order.orderNumber} from FAILED` +
          `${payment.failureReason ? `/${payment.failureReason}` : ''} to PAID (txn ${txnId ?? 'n/a'})`,
      );
    }

    try {
      // The only legal edge for a confirmed online order; side effects
      // (stock dispatch etc.) belong to OrderStatusService, not to us.
      await this.status.transition(
        order.id,
        OrderStatus.PREPARING,
        { type: 'SYSTEM' },
        {
          note: 'Paymob payment confirmed',
          expectedFrom: OrderStatus.AWAITING_PAYMENT,
        },
      );
    } catch (err) {
      // Money is confirmed but the order moved (e.g. cancelled concurrently).
      // Keep PAID as truth for reconciliation; a 500 makes Paymob retry.
      this.logger.error(
        `Payment confirmed for ${order.orderNumber} but AWAITING_PAYMENT→PREPARING was rejected — manual reconciliation needed`,
      );
      throw err;
    }

    await this.notifications.emit(NotificationEvents.ORDER_PAID, {
      orderId: order.id,
      orderNumber: order.orderNumber,
      userId: order.userId,
      email: order.guestEmail,
      phone: order.receiverPhone,
      totalCents: order.totalCents,
    });
    void this.events.publish('payment.paid', {
      orderId: order.id,
      orderNumber: order.orderNumber,
      paymentId: payment.id,
      amountCents: paidCents,
    });
    void this.events.publish('order.status_changed', {
      orderId: order.id,
      orderNumber: order.orderNumber,
      status: OrderStatus.PREPARING,
    });
    this.logger.log(
      `Paymob payment confirmed for ${order.orderNumber}: payment ${payment.id} → PAID, order → PREPARING (txn ${txnId ?? 'n/a'})`,
    );
    return { handled: true, reason: 'PAID' };
  }

  /**
   * Finds the attempt a delivery belongs to.
   *
   * Three channels are tried in order, because they are not all populated for
   * every payment method: `special_reference` (our Payment id) is the designed
   * one, Paymob's own order id and the `extras` claims are the fallbacks. Having
   * all three is what lets the first live test succeed even if one channel comes
   * back empty for a given integration.
   */
  private async resolveDelivery(
    obj: PaymobTransactionObject,
  ): Promise<ResolvedDelivery | null> {
    const merchantOrderId = idToString(obj.order?.merchant_order_id);
    const paymentIdFromClaims = idToString(
      (obj.payment_key_claims?.extra as Record<string, unknown> | undefined)
        ?.paymentId,
    );
    const paymobOrderId = idToString(obj.order?.id);

    const candidates: Prisma.PaymentWhereUniqueInput[] = [];
    if (merchantOrderId && isUuid(merchantOrderId)) {
      candidates.push({ id: merchantOrderId });
    }
    if (paymentIdFromClaims && isUuid(paymentIdFromClaims)) {
      candidates.push({ id: paymentIdFromClaims });
    }

    for (const where of candidates) {
      const found = await this.attachOrder(where);
      if (found) return found;
    }
    if (paymobOrderId) {
      const byProviderOrder = await this.prisma.payment.findFirst({
        where: { paymobOrderId },
        orderBy: { createdAt: 'desc' },
        select: { id: true },
      });
      if (byProviderOrder) {
        const found = await this.attachOrder({ id: byProviderOrder.id });
        if (found) return found;
      }
    }
    return null;
  }

  private async attachOrder(
    where: Prisma.PaymentWhereUniqueInput,
  ): Promise<ResolvedDelivery | null> {
    const payment = await this.prisma.payment.findUnique({
      where,
      select: {
        id: true,
        orderId: true,
        amountCents: true,
        status: true,
        failureReason: true,
        provider: true,
      },
    });
    if (!payment) return null;
    const order = await this.prisma.order.findUnique({
      where: { id: payment.orderId },
      select: PAYABLE_ORDER_SELECT,
    });
    if (!order) return null;
    return { payment, order };
  }

  /** Refusal that leaves every state untouched but is still recorded. */
  private async reject(
    order: PayableOrder,
    reason: string,
    txnId: string | null,
  ): Promise<void> {
    await this.audit.log({
      entity: 'Payment',
      entityId: order.id,
      action: 'WEBHOOK_REJECTED',
      after: { reason, transactionId: txnId, orderStatus: order.status },
      actorType: 'SYSTEM',
    });
  }

  /**
   * Money arrived that does not match what we asked for.
   *
   * The attempt is deliberately left open: the customer may still pay the right
   * amount, and silently failing it would hide a real charge that has to be
   * looked at. The transaction id is stored so the same delivery cannot be
   * re-processed, and the combination of audit plus error-level log is what makes
   * the review findable.
   */
  private async recordMismatch(
    order: PayableOrder,
    payment: ResolvedDelivery['payment'],
    txnId: string | null,
    reportedCents: number,
    raw: Record<string, unknown>,
    reason = 'AMOUNT_MISMATCH',
  ): Promise<void> {
    const note = `${reason} (reported ${reportedCents}, expected ${order.totalCents})`;
    if (txnId) {
      await this.prisma.payment
        .update({
          where: { id: payment.id },
          data: {
            paymobTransactionId: txnId,
            failureReason: note.slice(0, 120),
            rawWebhook: raw as Prisma.InputJsonValue,
          },
        })
        .catch((err: unknown) => {
          // Unique violation: another delivery already recorded this txn.
          this.logger.warn(
            `Mismatch note skipped for txn ${txnId} (${(err as Error).name ?? 'error'})`,
          );
        });
    }
    await this.audit.log({
      entity: 'Payment',
      entityId: order.id,
      action: 'PAYMENT_REVIEW_REQUIRED',
      after: {
        reason,
        paymentId: payment.id,
        orderNumber: order.orderNumber,
        transactionId: txnId,
        reportedAmountCents: reportedCents,
        expectedAmountCents: order.totalCents,
        orderCurrency: order.currency,
      },
      actorType: 'SYSTEM',
    });
    this.logger.error(
      `PAYMENT REVIEW: ${order.orderNumber} ${reason} — ${note} (txn ${txnId ?? 'n/a'})`,
    );
  }

  /**
   * Void / refund callback. Never rewrites a confirmed payment: an already PAID
   * row keeps its state and its `paidAt`, because the record of what the customer
   * actually paid must survive the reversal.
   */
  private async recordReversal(
    order: PayableOrder,
    payment: ResolvedDelivery['payment'],
    txnId: string | null,
    raw: Record<string, unknown>,
    obj: PaymobTransactionObject,
  ): Promise<void> {
    const kind = isTrue(obj.is_refunded) ? 'REFUNDED' : 'VOIDED';
    if (payment.status === PaymentStatus.PAID) {
      await this.audit.log({
        entity: 'Payment',
        entityId: payment.id,
        action: 'PAYMENT_REVERSAL_NOTICE',
        after: {
          kind,
          orderId: order.id,
          orderNumber: order.orderNumber,
          transactionId: txnId,
          note: 'Paid payment must keep its state; reversal to be reconciled manually',
        },
        actorType: 'SYSTEM',
      });
      this.logger.warn(
        `Paymob reports ${kind.toLowerCase()} for ${order.orderNumber} (txn ${txnId ?? 'n/a'}); paid record left intact`,
      );
      return;
    }
    await this.prisma.payment.updateMany({
      where: { id: payment.id, status: PaymentStatus.PENDING },
      data: {
        status: PaymentStatus.FAILED,
        failureReason: kind,
        ...(txnId ? { paymobTransactionId: txnId } : {}),
        rawWebhook: raw as Prisma.InputJsonValue,
      },
    });
    await this.audit.log({
      entity: 'Payment',
      entityId: payment.id,
      action: 'PAYMENT_REVERSAL_NOTICE',
      after: { kind, orderNumber: order.orderNumber, transactionId: txnId },
      actorType: 'SYSTEM',
    });
  }

  /**
   * QA-0053: when a success webhook was already recorded but PAID→PREPARING
   * (and stock dispatch) never finished, a Paymob retry must resume — not no-op.
   */
  private async resumeIncompleteConfirmation(
    order: PayableOrder,
    payment: ResolvedDelivery['payment'],
    txnId: string | null,
    resume?: {
      success: boolean;
      paidCents: number | null;
      raw: Record<string, unknown>;
    },
  ): Promise<WebhookResult> {
    const fresh = await this.prisma.order.findUnique({
      where: { id: order.id },
      select: {
        status: true,
        paymentStatus: true,
        paymentMethod: true,
        orderNumber: true,
        userId: true,
        guestEmail: true,
        receiverPhone: true,
        totalCents: true,
      },
    });
    if (
      fresh?.paymentMethod === PaymentMethod.ONLINE &&
      fresh.paymentStatus === PaymentStatus.PAID &&
      fresh.status === OrderStatus.AWAITING_PAYMENT
    ) {
      try {
        await this.status.transition(
          order.id,
          OrderStatus.PREPARING,
          { type: 'SYSTEM' },
          {
            note: 'Paymob payment confirmed (resumed after duplicate webhook)',
            expectedFrom: OrderStatus.AWAITING_PAYMENT,
          },
        );
      } catch (err) {
        this.logger.error(
          `Duplicate webhook resume for ${order.orderNumber}: PAID→PREPARING still rejected — manual reconciliation needed`,
        );
        throw err;
      }
      await this.notifications.emit(NotificationEvents.ORDER_PAID, {
        orderId: order.id,
        orderNumber: fresh.orderNumber,
        userId: fresh.userId,
        email: fresh.guestEmail,
        phone: fresh.receiverPhone,
        totalCents: fresh.totalCents,
      });
      void this.events.publish('payment.paid', {
        orderId: order.id,
        orderNumber: fresh.orderNumber,
        paymentId: payment.id,
        amountCents: payment.amountCents,
        resumed: true,
      });
      void this.events.publish('order.status_changed', {
        orderId: order.id,
        orderNumber: fresh.orderNumber,
        status: OrderStatus.PREPARING,
      });
      this.logger.log(
        `Resumed incomplete Paymob confirmation for ${order.orderNumber} (txn ${txnId ?? 'n/a'})`,
      );
      return { handled: true, reason: 'RESUMED' };
    }
    if (
      resume?.success &&
      resume.paidCents !== null &&
      resume.paidCents === order.totalCents &&
      resume.paidCents === payment.amountCents &&
      fresh?.paymentMethod === PaymentMethod.ONLINE &&
      fresh.paymentStatus === PaymentStatus.PENDING &&
      fresh.status === OrderStatus.AWAITING_PAYMENT
    ) {
      return this.confirmPayment(order, payment, txnId, resume.paidCents, resume.raw);
    }
    return { handled: true, reason: 'DUPLICATE' };
  }

  /**
   * QA-0062: gateway success after the payment window / cancel.
   * Persist the capture; if stock can still be reserved for a live AWAITING
   * path we never reach here (CAS already flipped). Otherwise mark manual
   * refund and notify admin — never silently drop money.
   */
  private async handlePaidAfterOrderMoved(
    order: PayableOrder,
    payment: ResolvedDelivery['payment'],
    txnId: string | null,
    paidCents: number,
    raw: Record<string, unknown>,
    orderStatus: string,
  ): Promise<WebhookResult> {
    // Prefer binding the capture onto the attempt row when it is still open /
    // failed; otherwise insert a visible PAID row for reconciliation.
    const stamped = await this.prisma.payment.updateMany({
      where: {
        id: payment.id,
        status: { in: [PaymentStatus.PENDING, PaymentStatus.FAILED] },
      },
      data: {
        status: PaymentStatus.PAID,
        paidAt: new Date(),
        failureReason: 'MANUAL_REFUND_REQUIRED',
        ...(txnId ? { paymobTransactionId: txnId } : {}),
        rawWebhook: raw as Prisma.InputJsonValue,
      },
    });
    if (stamped.count === 0 && txnId) {
      const seen = await this.prisma.payment.findFirst({
        where: { paymobTransactionId: txnId },
        select: { id: true },
      });
      if (!seen) {
        await this.prisma.payment.create({
          data: {
            orderId: order.id,
            provider: payment.provider || 'paymob',
            amountCents: paidCents,
            currency: order.currency,
            status: PaymentStatus.PAID,
            paidAt: new Date(),
            failureReason: 'MANUAL_REFUND_REQUIRED',
            paymobTransactionId: txnId,
            rawWebhook: raw as Prisma.InputJsonValue,
          },
        });
      }
    }

    const stockReservable = await this.canReReserveOrderStock(order.id);
    await this.audit.log({
      entity: 'Payment',
      entityId: order.id,
      action: 'MANUAL_REFUND_REQUIRED',
      after: {
        orderNumber: order.orderNumber,
        orderStatus,
        transactionId: txnId,
        amountCents: paidCents,
        stockReservable,
        note: stockReservable
          ? 'Gateway paid after order moved; stock appears available — admin must decide reopen vs refund'
          : 'Gateway paid after order moved; stock not reservable — refund customer',
      },
      actorType: 'SYSTEM',
    });
    void this.events.publish('payment.refund_required', {
      orderId: order.id,
      orderNumber: order.orderNumber,
      paymentId: payment.id,
      amountCents: paidCents,
      orderStatus,
      stockReservable,
      transactionId: txnId,
    });
    this.logger.error(
      `Paymob confirmed ${order.orderNumber} (txn ${txnId ?? 'n/a'}) while the order is ${orderStatus} — MANUAL_REFUND_REQUIRED (stockReservable=${stockReservable})`,
    );
    return { handled: true, reason: 'MANUAL_REFUND_REQUIRED' };
  }

  /** Best-effort check: every line still has enough availableStock to re-hold. */
  private async canReReserveOrderStock(orderId: string): Promise<boolean> {
    const items = await this.prisma.orderItem.findMany({
      where: { orderId, productId: { not: null } },
      select: { productId: true, quantity: true },
    });
    if (items.length === 0) return false;
    for (const item of items) {
      if (!item.productId) return false;
      const product = await this.prisma.product.findFirst({
        where: { id: item.productId, deletedAt: null },
        select: { availableStock: true },
      });
      if (!product || product.availableStock < item.quantity) return false;
    }
    return true;
  }

  private async persistWebhookEvent(
    provider: string,
    transactionId: string,
    eventKind: string,
    payload: Record<string, unknown>,
  ): Promise<boolean> {
    try {
      await this.prisma.webhookEvent.create({
        data: {
          provider,
          transactionId,
          eventKind,
          payload: payload as Prisma.InputJsonValue,
        },
      });
      return true;
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        return false;
      }
      this.logger.warn(`WebhookEvent write failed: ${String(err)}`);
      return true;
    }
  }
}

function coerceString(value: unknown): string {
  if (typeof value === 'string') return value;
  if (
    typeof value === 'number' ||
    typeof value === 'boolean' ||
    typeof value === 'bigint'
  )
    return String(value);
  return '';
}

/** Provider-supplied id, normalised for comparison and lookup. */
function idToString(value: unknown): string | null {
  const text = coerceString(value).trim();
  return text === '' ? null : text;
}

/** Text may only be used as a `uuid` lookup key once it really is one. */
function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    value,
  );
}

/**
 * A callback names the currency either as the ISO code (`"EGP"`, as in Paymob's
 * own sample transaction object) or as Paymob's numeric currency id (`832`).
 * Both are resolved to a code before being compared with the order; a value
 * that resolves to something else is a mismatch, and an empty one is simply not
 * a statement about currency at all.
 */
function currencyCode(value: unknown): string | null {
  const text = coerceString(value).trim();
  if (!text) return null;
  return PAYMOB_CURRENCY_IDS[text] ?? text.toUpperCase();
}

/**
 * Paymob sends booleans as JSON booleans, but wallet callbacks have been seen
 * with `"true"` and `1`; reading the field literally turned real successes into
 * failures, so every boolean is coerced the same way.
 */
function isTrue(value: unknown): boolean {
  return value === true || value === 'true' || value === 1 || value === '1';
}

/**
 * QA-0010: Paymob intention GET may omit `transactions[]`.
 * Prefer that array, then a singular `transaction`, then an explicit paid
 * intention (`confirmed` / paid status) with amount taken from `intention_detail`.
 * The intention id is never used as a transaction id — a later webhook carries
 * the real txn id and must still be able to match.
 */
export function extractSettledTransaction(
  intention: Record<string, unknown>,
): PaymobTransactionObject | null {
  const list = Array.isArray(intention.transactions)
    ? (intention.transactions as PaymobTransactionObject[])
    : [];
  const fromList = list.find(
    (t) => t && typeof t === 'object' && isTrue(t.success) && !isTrue(t.pending),
  );
  if (fromList) return fromList;

  const singular = firstSuccessfulTxn(intention.transaction);
  if (singular) return singular;

  const detail = asRecord(intention.intention_detail);
  const nested = firstSuccessfulTxn(detail?.transaction);
  if (nested) return nested;

  const statusText = coerceString(
    intention.payment_status ?? intention.status ?? intention.intention_status,
  )
    .trim()
    .toLowerCase();
  // `confirmed` is Paymob's paid flag on the intention. `processed` alone is not.
  const paidish =
    isTrue(intention.success) ||
    isTrue(intention.confirmed) ||
    statusText === 'paid' ||
    statusText === 'successful' ||
    statusText === 'success';
  if (!paidish) return null;

  const extras = flattenExtras(intention.extras);
  const txnId = intention.transaction_id ?? detail?.transaction_id ?? extras.transaction_id;
  return {
    id: txnId,
    success: true,
    pending: false,
    amount_cents: intention.amount_cents ?? intention.amount ?? detail?.amount ?? extras.amount_cents,
    currency: intention.currency ?? detail?.currency ?? extras.currency ?? 'EGP',
    order: {
      merchant_order_id: intention.special_reference ?? extras.paymentId,
    },
    payment_key_claims: {
      extra: {
        paymentId: extras.paymentId ?? intention.special_reference,
        orderId: extras.orderId,
      },
    },
  } as PaymobTransactionObject;
}

/**
 * Ids echoed by Paymob must agree with the payment row whose `providerRef`
 * we fetched. Missing ids are fine (the authenticated GET is the binding).
 * A present id that points somewhere else is refused.
 */
export function settlementBindsToAttempt(
  intention: Record<string, unknown>,
  settled: PaymobTransactionObject,
  attempt: { id: string; orderId: string },
): boolean {
  const extras = flattenExtras(intention.extras);
  const claims = asRecord(settled.payment_key_claims?.extra);
  const paymentIds = [
    idToString(intention.special_reference),
    idToString(extras.paymentId),
    idToString(settled.order?.merchant_order_id),
    idToString(claims?.paymentId),
  ];
  const orderIds = [idToString(extras.orderId), idToString(claims?.orderId)];
  return idsAgree(paymentIds, attempt.id) && idsAgree(orderIds, attempt.orderId);
}

function idsAgree(values: Array<string | null>, expected: string): boolean {
  return values.every((value) => value === null || value === expected);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function firstSuccessfulTxn(value: unknown): PaymobTransactionObject | null {
  const record = asRecord(value);
  if (!record || !isTrue(record.success) || isTrue(record.pending)) return null;
  return record as PaymobTransactionObject;
}

/** Paymob echoes creation extras either flat or under `creation_extras`. */
function flattenExtras(value: unknown): Record<string, unknown> {
  const extras = asRecord(value) ?? {};
  const creation = asRecord(extras.creation_extras) ?? {};
  return { ...creation, ...extras };
}

/**
 * `amount_cents` arrives as a STRING in the transaction callback. Anything that
 * is not a whole number is refused rather than rounded: rounding a charge amount
 * is exactly how a payment ends up confirmed for the wrong total.
 */
function intFromUnknown(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isInteger(value) ? value : null;
  }
  const text = coerceString(value).trim();
  if (!/^-?\d+$/.test(text)) return null;
  const parsed = Number(text);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

/**
 * A missing order is a 404, not the 400 AppException defaults to — and the same
 * answer is given for someone else's order, so the route cannot be used to probe
 * which order ids exist.
 */
function notFound(): AppException {
  return new AppException({
    code: ErrorCodes.PAYMENT_ORDER_NOT_FOUND,
    message: 'Order not found',
    status: HttpStatus.NOT_FOUND,
  });
}

function paymobWebhookKind(flags: {
  success: boolean;
  pending: boolean;
  errored: boolean;
  reversed: boolean;
}): string {
  if (flags.reversed) return 'reversed';
  if (flags.pending && !flags.success) return 'pending';
  if (!flags.success || flags.errored) return 'failed';
  return 'success';
}

function normalizePhone(value: string): string {
  return value.replace(/\D+/g, '').replace(/^20/, '').replace(/^0/, '');
}

const SENSITIVE = new Set<string>(PAYMOB_SENSITIVE_FIELDS);

/**
 * Deep copy with the credential and card fields removed.
 *
 * The callback is kept for reconciliation, and it nests the payment key claims
 * and the card source data inside the object — a top-level strip would have left
 * a masked PAN and gateway tokens in a JSON column that admin endpoints read.
 */
function sanitizeCallback(
  payload: PaymobTransactionCallback,
): Record<string, unknown> {
  const walk = (value: unknown, depth: number): unknown => {
    if (depth > 6) return '[truncated]';
    if (Array.isArray(value)) {
      return value.map((item) => walk(item, depth + 1));
    }
    if (value && typeof value === 'object') {
      const out: Record<string, unknown> = {};
      for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
        if (SENSITIVE.has(key)) continue;
        out[key] = walk(item, depth + 1);
      }
      return out;
    }
    return value;
  };
  return walk(payload, 0) as Record<string, unknown>;
}
