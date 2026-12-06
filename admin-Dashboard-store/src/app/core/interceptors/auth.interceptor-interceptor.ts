import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, switchMap, throwError } from 'rxjs';
import { AuthService, USE_CREDENTIALS } from '../services/auth.service';
import { environment } from '../../../environments/environment';

export const authInterceptorInterceptor: HttpInterceptorFn = (req, next) => {
  const authService = inject(AuthService);
  const router = inject(Router);
  const token = authService.accessToken();

  const isApiUrl = req.url.startsWith(environment.apiUrl);
  const isAuthEndpoint =
    req.url.includes('/auth/login') ||
    req.url.includes('/auth/register') ||
    req.url.includes('/auth/refresh');

  const withCreds =
    (environment.refreshCookieEnabled && isApiUrl) || req.context.get(USE_CREDENTIALS);

  let authReq = req;
  if (withCreds) {
    authReq = authReq.clone({ withCredentials: true });
  }
  if (isApiUrl && token && !isAuthEndpoint) {
    authReq = authReq.clone({
      setHeaders: {
        Authorization: `Bearer ${token}`,
      },
    });
  }

  return next(authReq).pipe(
    catchError((error: HttpErrorResponse) => {
      // If 401 on an authenticated call, attempt refresh once or logout
      if (error.status === 401 && isApiUrl && !isAuthEndpoint) {
        return authService.refresh().pipe(
          switchMap((refreshRes) => {
            if (refreshRes?.data?.tokens?.accessToken) {
              const retryReq = req.clone({
                setHeaders: {
                  Authorization: `Bearer ${refreshRes.data.tokens.accessToken}`,
                },
              });
              return next(retryReq);
            }
            authService.clearAuth();
            router.navigate(['/login']);
            return throwError(() => error);
          }),
          catchError((refreshErr) => {
            authService.clearAuth();
            router.navigate(['/login']);
            return throwError(() => refreshErr);
          })
        );
      }
      return throwError(() => error);
    })
  );
};
