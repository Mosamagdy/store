import { HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { finalize } from 'rxjs';
import { LoadingService } from '../services/loading.service';
import { environment } from '../../../environments/environment';

/** Counts in-flight requests against the configured API so a global progress
 * bar can reflect loading without every component wiring its own spinner. */
export const loadingInterceptorInterceptor: HttpInterceptorFn = (req, next) => {
  const loading = inject(LoadingService);
  const isApiUrl = req.url.startsWith(environment.apiUrl);

  if (!isApiUrl) {
    return next(req);
  }

  loading.begin();
  return next(req).pipe(finalize(() => loading.done()));
};
