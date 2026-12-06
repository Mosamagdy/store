import { ExecutionContext, Injectable } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';

/**
 * Attaches `req.user` when a valid bearer token is present, but never blocks
 * guests. Used per-route (not globally) for @OptionalAuth() endpoints like cart.
 */
@Injectable()
export class OptionalJwtAuthGuard extends AuthGuard('jwt') {
  canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<{ headers: Record<string, unknown> }>();
    const hasAuth = typeof request.headers['authorization'] === 'string';
    return hasAuth ? super.canActivate(context) : true;
  }

  // Swallow failures: an invalid token on an optional route behaves like "guest".
  override handleRequest<TUser>(err: unknown, user: TUser | false): TUser | undefined {
    return err || !user ? undefined : (user as TUser);
  }
}
