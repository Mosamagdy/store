import { Injectable, Injector, computed, inject, signal } from '@angular/core';
import { HttpClient, HttpContext, HttpContextToken } from '@angular/common/http';
import { Router } from '@angular/router';
import { Observable, catchError, finalize, map, of, shareReplay, tap, throwError } from 'rxjs';
import { environment } from '../../../environments/environment';
import {
  ApiEnvelope,
  AuthResult,
  AuthUser,
} from '../models/interfaces/auth.interface';
import { LoginDto } from '../models/dtos/login.dto';
import { RegisterDto } from '../models/dtos/register.dto';
import {
  clearLegacyTokenStorage,
  readStoredUser,
  writeStoredUser,
} from './auth-storage';
import { AdminStreamService } from '../layout/data-access/admin-stream.service';

export const USE_CREDENTIALS = new HttpContextToken<boolean>(() => false);

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly injector = inject(Injector);
  private readonly apiUrl = environment.apiUrl;
  private readonly cookieRefresh = environment.refreshCookieEnabled === true;

  readonly currentUser = signal<AuthUser | null>(readStoredUser());
  readonly accessToken = signal<string | null>(null);
  /** Legacy body refresh; unused when `refreshCookieEnabled` is on. */
  private refreshTokenMemory: string | null = null;
  /** Single-flight: parallel 401s share one in-flight refresh (QA-0041). */
  private refreshInFlight$: Observable<ApiEnvelope<AuthResult> | null> | null = null;

  readonly isAuthenticated = computed(() => !!this.accessToken() && !!this.currentUser());

  readonly isAdmin = computed(() => this.currentUser()?.role === 'ADMIN');

  readonly isStaff = computed(() => this.currentUser()?.role === 'STAFF');

  readonly isStaffOrAdmin = computed(() => this.isAdmin() || this.isStaff());

  readonly canDeleteProducts = computed(() => this.isAdmin());
  readonly canChangePrices = computed(() => this.isAdmin());
  readonly canRefundOrders = computed(() => this.isAdmin());

  readonly userDisplayName = computed(() => {
    const user = this.currentUser();
    if (!user) return 'زائر';
    return user.name?.trim() || user.email.split('@')[0] || 'مستخدم النظام';
  });

  readonly userRoleArabic = computed(() => {
    const role = this.currentUser()?.role;
    if (role === 'ADMIN') return 'مدير النظام المعملي';
    if (role === 'STAFF') return 'موظف متجر';
    if (role === 'CUSTOMER') return 'صيدلي معتمد · عميل';
    return 'مستخدم مسجل';
  });

  readonly userInitials = computed(() => {
    const user = this.currentUser();
    if (!user) return 'ز';
    if (user.name) {
      const parts = user.name.trim().split(/\s+/);
      if (parts.length >= 2) {
        return `${parts[0][0]}.${parts[1][0]}`.toUpperCase();
      }
      return parts[0].substring(0, 2).toUpperCase();
    }
    return user.email.substring(0, 2).toUpperCase();
  });

  constructor() {
    clearLegacyTokenStorage();
  }

  /**
   * On cold start with cookie auth, try silent refresh once so a returning
   * admin does not need to re-enter credentials.
   */
  bootstrapSession(): Observable<boolean> {
    if (this.accessToken()) return of(true);
    if (!this.cookieRefresh) return of(false);
    return this.refresh().pipe(
      map((res) => !!res?.data?.tokens?.accessToken),
      catchError(() => of(false)),
    );
  }

  register(dto: RegisterDto): Observable<ApiEnvelope<AuthResult>> {
    const payload: RegisterDto = {
      email: dto.email.trim().toLowerCase(),
      password: dto.password,
    };
    if (dto.name && dto.name.trim().length > 0) {
      payload.name = dto.name.trim();
    }

    return this.http
      .post<ApiEnvelope<AuthResult>>(`${this.apiUrl}/auth/register`, payload, this.authOpts())
      .pipe(
        tap((res) => {
          if (res?.data) this.handleAuthSuccess(res.data);
        }),
        catchError((err) => throwError(() => err)),
      );
  }

  login(dto: LoginDto): Observable<ApiEnvelope<AuthResult>> {
    const payload: LoginDto = {
      email: dto.email.trim().toLowerCase(),
      password: dto.password,
    };

    return this.http
      .post<ApiEnvelope<AuthResult>>(`${this.apiUrl}/auth/login`, payload, this.authOpts())
      .pipe(
        tap((res) => {
          if (res?.data) this.handleAuthSuccess(res.data);
        }),
        catchError((err) => throwError(() => err)),
      );
  }

  refresh(): Observable<ApiEnvelope<AuthResult> | null> {
    if (this.refreshInFlight$) {
      return this.refreshInFlight$;
    }

    const body = this.cookieRefresh
      ? {}
      : this.refreshTokenMemory
        ? { refreshToken: this.refreshTokenMemory }
        : null;
    if (!this.cookieRefresh && !body) {
      this.clearAuth();
      return of(null);
    }

    this.refreshInFlight$ = this.http
      .post<ApiEnvelope<AuthResult>>(`${this.apiUrl}/auth/refresh`, body, this.authOpts())
      .pipe(
        tap((res) => {
          if (res?.data) this.handleAuthSuccess(res.data);
        }),
        catchError((err) => {
          this.clearAuth();
          return throwError(() => err);
        }),
        finalize(() => {
          this.refreshInFlight$ = null;
        }),
        shareReplay({ bufferSize: 1, refCount: true }),
      );

    return this.refreshInFlight$;
  }

  /**
   * Revoke refresh cookie/token server-side and clear memory.
   * Does not navigate — used after password change before a delayed redirect.
   */
  endSession(): Observable<void> {
    const body = this.cookieRefresh
      ? {}
      : this.refreshTokenMemory
        ? { refreshToken: this.refreshTokenMemory }
        : undefined;
    const logout$ =
      body !== undefined || this.cookieRefresh
        ? this.http.post<void>(`${this.apiUrl}/auth/logout`, body ?? {}, this.authOpts())
        : of(void 0);

    return logout$.pipe(
      catchError(() => of(void 0)),
      map(() => {
        this.clearAuth();
      }),
    );
  }

  logout(): Observable<void> {
    return this.endSession().pipe(
      map(() => {
        this.router.navigate(['/login']);
      }),
    );
  }

  fetchProfile(): Observable<ApiEnvelope<AuthUser>> {
    return this.http.get<ApiEnvelope<AuthUser>>(`${this.apiUrl}/me`).pipe(
      tap((res) => {
        if (res?.data) {
          const current = this.currentUser() || ({} as AuthUser);
          const updated = { ...current, ...res.data };
          this.currentUser.set(updated);
          writeStoredUser(updated);
        }
      }),
    );
  }

  changePassword(dto: {
    currentPassword: string;
    newPassword: string;
  }): Observable<ApiEnvelope<{ updated: boolean }>> {
    return this.http.post<ApiEnvelope<{ updated: boolean }>>(
      `${this.apiUrl}/me/password`,
      dto,
    );
  }

  private handleAuthSuccess(authResult: AuthResult): void {
    const { user, tokens } = authResult;
    this.currentUser.set(user);
    this.accessToken.set(tokens.accessToken);
    if (!this.cookieRefresh) {
      this.refreshTokenMemory = tokens.refreshToken;
    }
    writeStoredUser(user);
  }

  clearAuth(): void {
    // QA-0059: tear down SSE/poll without creating an Auth↔Stream constructor cycle.
    try {
      this.injector.get(AdminStreamService).disconnect();
    } catch {
      /* stream not constructed yet */
    }
    this.currentUser.set(null);
    this.accessToken.set(null);
    this.refreshTokenMemory = null;
    this.refreshInFlight$ = null;
    writeStoredUser(null);
    clearLegacyTokenStorage();
  }

  /** Auth endpoints that must send/receive httpOnly refresh cookies. */
  private authOpts(): {
    withCredentials: boolean;
    context: HttpContext;
    headers?: Record<string, string>;
  } {
    return {
      withCredentials: this.cookieRefresh,
      context: new HttpContext().set(USE_CREDENTIALS, this.cookieRefresh),
      // QA-0038: custom header for cookie CSRF defense on refresh/logout.
      headers: this.cookieRefresh
        ? { 'X-Requested-With': 'XMLHttpRequest', 'X-CSRF': '1' }
        : undefined,
    };
  }
}