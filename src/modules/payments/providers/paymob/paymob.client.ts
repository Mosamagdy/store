import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppException } from '../../../../common/exceptions/app.exception.js';
import { ErrorCodes } from '../../../../common/exceptions/error-codes.js';
import type {
  PaymobIntentionRequest,
  PaymobIntentionResponse,
} from './paymob.types.js';

/**
 * How long to wait for the gateway before giving the customer's request up.
 * Deliberately below the interactive-transaction budget: this call is made
 * OUTSIDE any database transaction, and a hung provider must not hold a
 * request open long enough to look like a hung application.
 */
const REQUEST_TIMEOUT_MS = 10_000;

/**
 * Upper bound on the provider error text kept in the log. Paymob answers
 * validation failures with the rejected field values in plain text, which can
 * include the customer's phone number and address.
 */
const LOG_BODY_LIMIT = 500;

/**
 * Raw HTTP layer for the Paymob Intention API (Unified Checkout).
 *
 * One endpoint, one call per payment attempt: `POST /v1/intention/` authenticated
 * with the SECRET key as `Authorization: Token <key>`. There is no token
 * exchange and no session step any more — the browser-side checkout takes the
 * `client_secret` returned here plus the PUBLIC key, so the secret key never
 * reaches the client.
 *
 * Global `fetch` is used so no HTTP dependency is added. Provider response
 * bodies are logged server-side only and never returned to the caller: they can
 * contain PII and gateway internals, while the client just needs to know that
 * the gateway could not take the payment.
 */
@Injectable()
export class PaymobClient {
  private readonly logger = new Logger(PaymobClient.name);

  constructor(private readonly config: ConfigService) {}

  private get baseUrl(): string {
    return this.config.get<string>('paymob.baseUrl') ?? '';
  }

  private get secretKey(): string {
    return this.config.get<string>('paymob.secretKey') ?? '';
  }

  /**
   * Everything a payment attempt needs, checked together: a missing public key
   * or integration id would produce an intention the browser cannot open, so
   * the attempt is refused before a PENDING row exists.
   */
  isConfigured(): boolean {
    const ids = this.config.get<number[]>('paymob.integrationIds') ?? [];
    return Boolean(this.secretKey && this.publicKey && ids.length > 0);
  }

  get publicKey(): string {
    return this.config.get<string>('paymob.publicKey') ?? '';
  }

  get integrationIds(): number[] {
    return this.config.get<number[]>('paymob.integrationIds') ?? [];
  }

  /**
   * Creates the intention. The trailing slash in the path is part of the
   * documented endpoint (`/v1/intention/`); Paymob's own collection uses it and
   * dropping it is the classic "works in the sandbox, 404 in production" trap.
   */
  async createIntention(
    body: PaymobIntentionRequest,
  ): Promise<PaymobIntentionResponse> {
    if (!this.secretKey) {
      this.unavailable('PAYMOB_SECRET_KEY is not configured', HttpStatus.SERVICE_UNAVAILABLE);
    }
    const path = '/v1/intention/';
    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}${path}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Token ${this.secretKey}`,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (err) {
      // Timeout / DNS / TLS: the gateway was never told about this attempt.
      this.logger.error(
        `Paymob request failed: ${path} (${(err as Error).name})`,
      );
      this.unavailable(
        'Payment provider is unreachable',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }

    if (!response.ok) {
      // Status + body go to the log, never to the client. The status alone is
      // enough to tell "we sent something wrong" (4xx) from "they are down"
      // (5xx), which is also what the caller's retry story depends on.
      const detail = await this.readErrorBody(response);
      this.logger.warn(
        `Paymob ${path} responded ${response.status}${detail ? `: ${detail}` : ''}`,
      );
      this.unavailable(
        'Payment provider rejected the request',
        // A 4xx means our request was malformed — retrying it unchanged would
        // fail the same way, so it is reported as a bad gateway rather than an
        // unavailable service.
        response.status >= 400 && response.status < 500
          ? HttpStatus.BAD_GATEWAY
          : HttpStatus.SERVICE_UNAVAILABLE,
      );
    }

    let data: PaymobIntentionResponse;
    try {
      data = (await response.json()) as PaymobIntentionResponse;
    } catch {
      return this.unavailable(
        'Payment provider returned unreadable data',
        HttpStatus.BAD_GATEWAY,
      );
    }
    if (!data || typeof data.id !== 'string' || !data.id) {
      this.logger.warn('Paymob intention response carried no intention id');
      return this.unavailable(
        'Payment provider did not return an intention',
        HttpStatus.BAD_GATEWAY,
      );
    }
    return data;
  }

  /** Best-effort intention poll for reconciliation jobs (non-throwing). */
  async fetchIntention(intentionId: string): Promise<Record<string, unknown> | null> {
    if (!this.secretKey || !intentionId) return null;
    const path = `/v1/intention/${encodeURIComponent(intentionId)}/`;
    try {
      const response = await fetch(`${this.baseUrl}${path}`, {
        method: 'GET',
        headers: { Authorization: `Token ${this.secretKey}` },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (!response.ok) return null;
      return (await response.json()) as Record<string, unknown>;
    } catch {
      return null;
    }
  }

  private async readErrorBody(response: Response): Promise<string> {
    try {
      const text = await response.text();
      return text.replace(/\s+/g, ' ').trim().slice(0, LOG_BODY_LIMIT);
    } catch {
      return '';
    }
  }

  private unavailable(message: string, status: HttpStatus): never {
    throw new AppException({
      code: ErrorCodes.PAYMENT_PROVIDER_UNAVAILABLE,
      message,
      status,
    });
  }
}
