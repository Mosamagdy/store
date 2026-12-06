import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter } from '@angular/router';
import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';
import { routes } from './app.routes';
import { authInterceptorInterceptor } from './core/interceptors/auth.interceptor-interceptor';
import { errorInterceptorInterceptor } from './core/interceptors/error.interceptor-interceptor';
import { loadingInterceptorInterceptor } from './core/interceptors/loading.interceptor-interceptor';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes),
    // Chain order = nesting: loading (outer) -> error -> auth (inner).
    // auth is innermost so it owns 401 refresh/retry before error toasts fire.
    provideHttpClient(
      withFetch(),
      withInterceptors([
        loadingInterceptorInterceptor,
        errorInterceptorInterceptor,
        authInterceptorInterceptor,
      ])
    ),
  ],
};
