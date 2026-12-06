import { DestroyRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminStreamService } from './admin-stream.service';
import { AuthService } from '../../services/auth.service';
import { NotificationService } from '../../services/notification.service';
import { AdminInboxService } from './admin-inbox.service';
import { ProductService } from '../../features/products/data-access/product.service';
import { environment } from '../../../../environments/environment';

/**
 * QA-0039 / QA-0059: connect → disconnect → reconnect must not stack EventSources.
 */
describe('AdminStreamService lifecycle', () => {
  let service: AdminStreamService;
  let httpMock: HttpTestingController;
  const closes: Array<() => void> = [];

  beforeEach(() => {
    closes.length = 0;
    class FakeEventSource {
      onopen: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor(public url: string) {
        closes.push(() => this.close());
        queueMicrotask(() => this.onopen?.());
      }
      addEventListener() {
        /* no-op */
      }
      close() {
        /* no-op */
      }
    }
    (globalThis as unknown as { EventSource: typeof FakeEventSource }).EventSource =
      FakeEventSource;

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        AdminStreamService,
        {
          provide: AuthService,
          useValue: {
            isStaffOrAdmin: () => true,
          },
        },
        { provide: NotificationService, useValue: { info: vi.fn(), warning: vi.fn() } },
        {
          provide: AdminInboxService,
          useValue: { refreshUnreadCount: () => ({ pipe: () => ({ subscribe: () => undefined }) }) },
        },
        { provide: ProductService, useValue: { removeProductFromList: vi.fn() } },
        { provide: DestroyRef, useValue: { onDestroy: vi.fn() } },
      ],
    });
    service = TestBed.inject(AdminStreamService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
    service.disconnect();
  });

  it('does not open a second SSE while already connected', () => {
    service.connect();
    const req = httpMock.expectOne(`${environment.apiUrl}/admin/stream/ticket`);
    req.flush({ data: { ticket: 't1' } });
    expect(service.mode()).toBe('live');
    expect(service.hasOpenEventSource()).toBe(true);

    service.connect(); // guarded by mode !== 'off'
    httpMock.expectNone(`${environment.apiUrl}/admin/stream/ticket`);

    service.disconnect();
    expect(service.mode()).toBe('off');
    expect(service.hasOpenEventSource()).toBe(false);

    service.connect();
    const req2 = httpMock.expectOne(`${environment.apiUrl}/admin/stream/ticket`);
    req2.flush({ data: { ticket: 't2' } });
    expect(service.mode()).toBe('live');
  });
});
