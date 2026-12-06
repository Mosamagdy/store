import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, throwError } from 'rxjs';
import { NotificationService } from '../services/notification.service';

/**
 * Global error handler. Surfaces a single toast per failed request using the
 * backend error envelope `{ error: { code, message, statusCode } }`.
 * 401 is intentionally skipped: the auth interceptor owns refresh/retry and
 * session-expiry redirect, so we must not double-report it here.
 */
export const errorInterceptorInterceptor: HttpInterceptorFn = (req, next) => {
  const notifications = inject(NotificationService);

  return next(req).pipe(
    catchError((err: HttpErrorResponse) => {
      if (err.status !== 401) {
        const envelope = (err.error as any)?.error;
        const message: string =
          envelope?.message ||
          (err.status === 0
            ? 'تعذّر الاتصال بالخادم. تحقّق من اتصالك أو من تشغيل الواجهة الخلفية.'
            : `حدث خطأ غير متوقع (${err.status || 'غير معروف'}).`);
        notifications.error(message);
      }
      return throwError(() => err);
    })
  );
};
