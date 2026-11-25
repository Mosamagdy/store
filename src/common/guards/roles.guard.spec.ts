import { ForbiddenException, type ExecutionContext } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import { Role } from '@prisma/client';
import { RolesGuard } from './roles.guard.js';
import { IS_PUBLIC_KEY } from '../decorators/current-user.decorator.js';
import { ROLES_KEY } from '../decorators/roles.decorator.js';
import { ADMIN_ONLY_ROLES, ADMIN_PANEL_ROLES } from '../constants/admin-roles.js';
import type { AuthenticatedUser } from '../types/authenticated-user.type.js';

const customer: AuthenticatedUser = {
  id: 'u1',
  email: 'c@example.com',
  role: Role.CUSTOMER,
  isGuest: false,
};
const admin: AuthenticatedUser = { ...customer, id: 'u2', role: Role.ADMIN };
const staff: AuthenticatedUser = { ...customer, id: 'u3', role: Role.STAFF };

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

  describe('QA-0037 STAFF restrictions', () => {
    it.each(['create', 'update-price', 'delete', 'refund'] as const)(
      'blocks STAFF from %s (ADMIN_ONLY)',
      () => {
        const { guard, context } = setup({
          roles: [...ADMIN_ONLY_ROLES],
          user: staff,
        });
        expect(() => guard.canActivate(context)).toThrow('Insufficient role');
      },
    );

    it('allows ADMIN on ADMIN_ONLY routes', () => {
      const { guard, context } = setup({
        roles: [...ADMIN_ONLY_ROLES],
        user: admin,
      });
      expect(guard.canActivate(context)).toBe(true);
    });

    it('allows STAFF on general ADMIN_PANEL routes', () => {
      const { guard, context } = setup({
        roles: [...ADMIN_PANEL_ROLES],
        user: staff,
      });
      expect(guard.canActivate(context)).toBe(true);
    });
  });
});
