import { ForbiddenException, type ExecutionContext } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import { Role } from '@prisma/client';
import { RolesGuard } from './roles.guard.js';
import { IS_PUBLIC_KEY } from '../decorators/current-user.decorator.js';
import { ROLES_KEY } from '../decorators/roles.decorator.js';
import type { AuthenticatedUser } from '../types/authenticated-user.type.js';

const customer: AuthenticatedUser = {
  id: 'u1',
  email: 'c@example.com',
  role: Role.CUSTOMER,
  isGuest: false,
};
const admin: AuthenticatedUser = { ...customer, id: 'u2', role: Role.ADMIN };

/**
 * Builds the guard with a metadata stub, so the role logic is exercised as a
 * pure unit (no Nest container, no passport, no DB).
 */
function setup(options: { roles?: Role[]; isPublic?: boolean; user?: AuthenticatedUser }) {
  const meta: Record<string, unknown> = {};
  if (options.roles) meta[ROLES_KEY] = options.roles;
  if (options.isPublic !== undefined) meta[IS_PUBLIC_KEY] = options.isPublic;

  const reflector = {
    getAllAndOverride<T>(key: string): T | undefined {
      return meta[key] as T | undefined;
    },
  } as unknown as Reflector;

  const context = {
    getHandler: () => () => undefined,
    getClass: () => class Controller {},
    switchToHttp: () => ({ getRequest: () => ({ user: options.user }) }),
  } as unknown as ExecutionContext;

  return { guard: new RolesGuard(reflector), context };
}

describe('RolesGuard', () => {
  it('lets routes without @Roles through (JwtAuthGuard still protects them)', () => {
    const { guard, context } = setup({ user: customer });
    expect(guard.canActivate(context)).toBe(true);
  });

  it('rejects an unauthenticated request on a role-restricted route', () => {
    const { guard, context } = setup({ roles: [Role.ADMIN] });
    expect(() => guard.canActivate(context)).toThrow(ForbiddenException);
  });

  it('rejects a CUSTOMER on an ADMIN route (scenario: customer cannot reach admin)', () => {
    const { guard, context } = setup({ roles: [Role.ADMIN], user: customer });
    expect(() => guard.canActivate(context)).toThrow('Insufficient role');
  });

  it('allows an ADMIN on an ADMIN route', () => {
    const { guard, context } = setup({ roles: [Role.ADMIN], user: admin });
    expect(guard.canActivate(context)).toBe(true);
  });

  it('allows a user whose role is one of several accepted roles', () => {
    const { guard, context } = setup({ roles: [Role.ADMIN, Role.CUSTOMER], user: customer });
    expect(guard.canActivate(context)).toBe(true);
  });

  it('fails closed when a route is both @Public() and @Roles() (misconfiguration)', () => {
    const { guard, context } = setup({ roles: [Role.ADMIN], isPublic: true, user: admin });
    expect(() => guard.canActivate(context)).toThrow('misconfigured');
  });
});
