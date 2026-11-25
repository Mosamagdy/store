import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { TokenService } from '../auth/token.service.js';

export interface IssuedClaimToken {
  /** Raw one-time token — returned to the guest exactly once, never stored. */
  token: string;
  /** AuthToken row id, snapshotted onto Order.claimTokenId. */
  tokenId: string;
}

/**
 * Domain adapter around TokenService for guest-order claim tokens.
 * Lives in checkout so callers never reach into auth internals.
 */
@Injectable()
export class ClaimTokenService {
  constructor(private readonly tokens: TokenService) {}

  /** Create a claim token for a just-created guest order (inside the caller tx). */
  async issue(
    tx: Prisma.TransactionClient,
    orderId: string,
    guestEmail: string,
  ): Promise<IssuedClaimToken> {
    return this.tokens.createClaimToken(orderId, guestEmail, tx);
  }

  /** Non-consuming verification used by the claim-account flow. */
  peek(rawToken: string): Promise<{ orderId: string; email: string } | null> {
    return this.tokens.peekClaimToken(rawToken);
  }
}
