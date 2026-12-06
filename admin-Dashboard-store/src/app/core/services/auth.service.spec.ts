import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from './auth.service';
import { AdminStreamService } from '../layout/data-access/admin-stream.service';
import { environment } from '../../../environments/environment';

describe('AuthService', () => {
  let service: AuthService;
  let httpMock: HttpTestingController;
  let streamDisconnect: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    streamDisconnect = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        {
          provide: AdminStreamService,
          useValue: {
            disconnect: streamDisconnect,
            connect: vi.fn(),
            mode: () => 'off',
          },
        },
      ],
    });
    service = TestBed.inject(AuthService);
    httpMock = TestBed.inject(HttpTestingController);
    // Cookie-mode refresh posts `{}` without a body token.
    (service as unknown as { cookieRefresh: boolean }).cookieRefresh = true;
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('single-flights parallel refresh calls (QA-0041)', () => {
    const results: unknown[] = [];
    service.refresh().subscribe((r) => results.push(r));
    service.refresh().subscribe((r) => results.push(r));

    const reqs = httpMock.match(`${environment.apiUrl}/auth/refresh`);
    expect(reqs.length).toBe(1);

    const payload = {
      data: {
        user: { id: 'u1', email: 'a@b.c', name: 'A', role: 'ADMIN' },
        tokens: { accessToken: 'atok', refreshToken: 'rtok' },
      },
    };
    reqs[0].flush(payload);

    expect(results).toHaveLength(2);
    expect(results[0]).toEqual(payload);
    expect(results[1]).toEqual(payload);
    expect(service.accessToken()).toBe('atok');
  });

  it('disconnects admin SSE on clearAuth / logout cycles (QA-0059)', () => {
    service.clearAuth();
    expect(streamDisconnect).toHaveBeenCalledTimes(1);

    // Re-login then logout again must disconnect again — no sticky connection.
    service.clearAuth();
    expect(streamDisconnect).toHaveBeenCalledTimes(2);
  });
});
