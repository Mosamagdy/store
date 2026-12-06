import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Role } from '@prisma/client';
import { ROLES_KEY } from '../decorators/roles.decorator.js';
import { IS_PUBLIC_KEY } from '../decorators/current-user.decorator.js';
import type { AuthenticatedUser } from '../types/authenticated-user.type.js';
import type { RequestContext } from '../types/request-context.type.js';

/**
 * Role enforcement. Default-deny for admin surfaces: any handler carrying
 * @Roles(...) requires a matching user. Routes without @Roles pass through
 * (they are still protected by the global JwtAuthGuard unless @Public()).
 */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<Role[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!required || required.length === 0) return true;

    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      // Misuse guard: role-restricted routes must never be public.
      throw new ForbiddenException('Route is misconfigured');
    }

    const user = (context.switchToHttp().getRequest<RequestContext>()).user as
      | AuthenticatedUser
      | undefined;
    if (!user) throw new ForbiddenException('Authentication required');
    if (!required.includes(user.role)) {
      throw new ForbiddenException('Insufficient role');
    }
    return true;
  }
}
