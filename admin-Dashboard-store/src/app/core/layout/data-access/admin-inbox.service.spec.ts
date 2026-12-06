import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { firstValueFrom } from 'rxjs';
import { AdminInboxService } from './admin-inbox.service';
import { environment } from '../../../../environments/environment';
import type { AdminNotificationRow } from '../../models/interfaces/admin-notification.interface';

const BASE = `${environment.apiUrl}/admin/notifications`;

function rowFixture(partial: Partial<AdminNotificationRow> = {}): AdminNotificationRow {
  return {
    id: 'n-1',
    event: 'LOW_STOCK',
    title: 'مخزون منخفض: EXR-SRM-008',
    body: 'بقي 2 من 10',
    severity: 'WARNING',
    link: '/products?q=EXR-SRM-008',
    refType: 'Product',
    refId: 'p-1',
    isRead: false,
    createdAt: '2026-11-10T10:00:00.000Z',
    ...partial,
  };
}

describe('AdminInboxService', () => {
  let service: AdminInboxService;
  let httpMock: HttpTestingController;

  const countReq = () => httpMock.expectOne(`${BASE}/unread-count`);
  const listReq = () => httpMock.expectOne((r) => r.url === BASE);

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(AdminInboxService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  describe('unread badge', () => {
    it('starts with no answer at all rather than a zero', () => {
      expect(service.unreadCount()).toBeNull();
      expect(service.hasUnread()).toBe(false);
      expect(service.countUnavailable()).toBe(false);
    });

    it('stores whatever the server counted and timestamps the answer', async () => {
      const promise = firstValueFrom(service.refreshUnreadCount());
      countReq().flush({ data: { unreadCount: 4 } });

      expect(await promise).toBe(4);
      expect(service.unreadCount()).toBe(4);
      expect(service.hasUnread()).toBe(true);
      expect(service.lastCountAt()).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    });

    it('clears the badge and flags it unavailable when the request fails', async () => {
      const first = firstValueFrom(service.refreshUnreadCount());
      countReq().flush({ data: { unreadCount: 7 } });
      await first;

      const second = firstValueFrom(service.refreshUnreadCount());
      countReq().error(new ProgressEvent('error'));
      await second;

      // A number that can no longer be confirmed is worse than an empty badge.
      expect(service.unreadCount()).toBeNull();
      expect(service.countUnavailable()).toBe(true);
    });
  });

  describe('inbox list', () => {
    it('asks for page 1 of the current filter and keeps meta + unread count', async () => {
      const promise = firstValueFrom(service.loadInbox());
      listReq().flush({
        data: [rowFixture()],
        meta: { page: 1, limit: 15, total: 22, totalPages: 2, unreadCount: 3 },
      });

      const rows = await promise;
      expect(rows).toHaveLength(1);
      expect(service.meta()?.total).toBe(22);
      expect(service.unreadCount()).toBe(3);
    });

    it('sends state=unread when the unread tab is active', async () => {
      const promise = firstValueFrom(service.setFilter('unread'));
      const req = listReq();
      expect(req.request.params.get('state')).toBe('unread');
      expect(req.request.params.get('limit')).toBe('15');

      req.flush({
        data: [],
        meta: { page: 1, limit: 15, total: 0, totalPages: 1, unreadCount: 0 },
      });
      await promise;

      expect(service.filter()).toBe('unread');
      expect(service.rows()).toEqual([]);
    });

    it('empties the panel and surfaces the server message on failure', async () => {
      const ok = firstValueFrom(service.loadInbox());
      listReq().flush({
        data: [rowFixture()],
        meta: { page: 1, limit: 15, total: 1, totalPages: 1, unreadCount: 1 },
      });
      await ok;

      const failing = firstValueFrom(service.loadInbox());
      listReq().flush(
        { error: { code: 'DB', message: 'انقطع الاتصال بقاعدة البيانات', statusCode: 503 } },
        { status: 503, statusText: 'Unavailable' },
      );
      await failing;

      expect(service.rows()).toEqual([]);
      expect(service.listError()).toBe('انقطع الاتصال بقاعدة البيانات');
    });

    it('falls back to a generic message when the error carries none', async () => {
      const promise = firstValueFrom(service.loadInbox());
      listReq().error(new ProgressEvent('error'));
      await promise;

      expect(service.listError()).toBe('تعذّر تحميل صندوق الإشعارات من الخادم.');
    });
  });

  describe('marking read', () => {
    it('flips the row and decrements the badge only after the PATCH succeeds', async () => {
      const unread = rowFixture();
      const loaded = firstValueFrom(service.loadInbox());
      listReq().flush({
        data: [unread],
        meta: { page: 1, limit: 15, total: 1, totalPages: 1, unreadCount: 2 },
      });
      await loaded;
      expect(service.unreadCount()).toBe(2);

      const patched = firstValueFrom(service.markRead(unread.id));
      httpMock.expectOne(`${BASE}/${unread.id}/read`).flush({ data: { ...unread, isRead: true } });
      await patched;

      expect(service.rows()[0].isRead).toBe(true);
      expect(service.unreadCount()).toBe(1);
    });

    it('leaves the row unread when the PATCH fails', async () => {
      const unread = rowFixture();
      const loaded = firstValueFrom(service.loadInbox());
      listReq().flush({
        data: [unread],
        meta: { page: 1, limit: 15, total: 1, totalPages: 1, unreadCount: 1 },
      });
      await loaded;

      const patched = firstValueFrom(service.markRead(unread.id));
      httpMock.expectOne(`${BASE}/${unread.id}/read`).error(new ProgressEvent('error'));
      await patched;

      expect(service.rows()[0].isRead).toBe(false);
      expect(service.unreadCount()).toBe(1);
    });

    it('zeroes the badge from the server count on mark-all-read', async () => {
      const loaded = firstValueFrom(service.loadInbox());
      listReq().flush({
        data: [rowFixture(), rowFixture({ id: 'n-2' })],
        meta: { page: 1, limit: 15, total: 2, totalPages: 1, unreadCount: 2 },
      });
      await loaded;

      const updated = firstValueFrom(service.markAllRead());
      httpMock.expectOne(`${BASE}/read-all`).flush({ data: { updated: 2 } });

      expect(await updated).toBe(2);
      expect(service.rows().every((r) => r.isRead)).toBe(true);
      expect(service.unreadCount()).toBe(0);
    });
  });

  describe('low-stock scan', () => {
    it('posts to the scan endpoint and reports what the server found', async () => {
      const promise = firstValueFrom(service.scanLowStock());
      httpMock.expectOne(`${BASE}/scan-low-stock`).flush({
        data: { candidates: 6, dispatched: 6 },
      });

      expect(await promise).toEqual({ candidates: 6, dispatched: 6 });
    });

    it('returns null instead of throwing when the scan fails', async () => {
      const promise = firstValueFrom(service.scanLowStock());
      httpMock.expectOne(`${BASE}/scan-low-stock`).error(new ProgressEvent('error'));

      await expect(promise).resolves.toBeNull();
    });
  });
});
