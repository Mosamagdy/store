import { CanActivateFn, Router } from '@angular/router';
import { inject } from '@angular/core';
import { map } from 'rxjs';
import { AuthService } from '../services/auth.service';
import { environment } from '../../../environments/environment';

function staffOrAdminAllowed(authService: AuthService): boolean {
  return authService.isStaffOrAdmin();
}

export const authGuardGuard: CanActivateFn = (route, state) => {
  const authService = inject(AuthService);
  const router = inject(Router);

  if (authService.isAuthenticated()) {
    if (staffOrAdminAllowed(authService)) {
      return true;
    }
    authService.clearAuth();
    return router.createUrlTree(['/login'], {
      queryParams: { unauthorized: 'not-admin' },
    });
  }

  if (environment.refreshCookieEnabled) {
    return authService.bootstrapSession().pipe(
      map((ok) => {
        if (ok && staffOrAdminAllowed(authService)) {
          return true;
        }
        if (ok) {
          authService.clearAuth();
          return router.createUrlTree(['/login'], {
            queryParams: { unauthorized: 'not-admin' },
          });
        }
        return router.createUrlTree(['/login'], {
          queryParams: { returnUrl: state.url },
        });
      }),
    );
  }

  return router.createUrlTree(['/login'], {
    queryParams: { returnUrl: state.url },
  });
};

export const guestGuardGuard: CanActivateFn = () => {
  const authService = inject(AuthService);
  const router = inject(Router);

  if (authService.isAuthenticated() && authService.isStaffOrAdmin()) {
    return router.createUrlTree(['/inventory']);
  }

  return true;
};