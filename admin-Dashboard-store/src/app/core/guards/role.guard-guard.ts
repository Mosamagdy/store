import { CanActivateFn, Router } from '@angular/router';
import { inject } from '@angular/core';
import { AuthService } from '../services/auth.service';

/**
 * Role-based route guard. Activate only when the authenticated user's role is
 * listed in the route's `data.roles`. Unauthenticated users are sent to login;
 * authenticated users without the required role are bounced to the dashboard.
 */
export const roleGuardGuard: CanActivateFn = (route, state) => {
  const authService = inject(AuthService);
  const router = inject(Router);

  if (!authService.isAuthenticated()) {
    return router.createUrlTree(['/login'], {
      queryParams: { returnUrl: state.url },
    });
  }

  const allowed = (route.data['roles'] as string[] | undefined) ?? [];
  const role = authService.currentUser()?.role ?? '';

  if (allowed.length === 0 || allowed.includes(role)) {
    return true;
  }

  return router.createUrlTree(['/inventory'], {
    queryParams: { unauthorized: 'insufficient-role' },
  });
};
