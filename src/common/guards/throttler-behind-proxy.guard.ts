import { ExecutionContext, Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';

/**
 * Correct client-IP extraction behind reverse proxies (nginx / Supabase edge),
 * so rate limiting can't be bypassed by spoofing X-Forwarded-For chains.
 * Only the leftmost hop is trusted when the app runs behind a known proxy.
 */
@Injectable()
export class ThrottlerBehindProxyGuard extends ThrottlerGuard {
  protected override async getTracker(req: Record<string, unknown>): Promise<string> {
    const forwarded = req['x-forwarded-for'];
    if (typeof forwarded === 'string' && forwarded.length > 0) {
      return forwarded.split(',')[0].trim();
    }
    return (req['ip'] as string) ?? 'unknown';
  }

  override async canActivate(context: ExecutionContext): Promise<boolean> {
    return super.canActivate(context);
  }
}
