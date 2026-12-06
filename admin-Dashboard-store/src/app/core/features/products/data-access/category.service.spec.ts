import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { CategoryService } from './category.service';
import { environment } from '../../../../../environments/environment';

const URL = `${environment.apiUrl}/admin/categories`;

describe('CategoryService', () => {
  let service: CategoryService;
  let httpMock: HttpTestingController;

  const req = () => httpMock.expectOne((r) => r.url === URL);

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(CategoryService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  it('claims nothing about the catalogue before the server answers', () => {
    expect(service.categories()).toEqual([]);
    expect(service.error()).toBeNull();
    expect(service.loading()).toBe(false);

    service.fetchCategories().subscribe();
    expect(service.loading()).toBe(true);
    req().flush({ data: [] });
    expect(service.loading()).toBe(false);
  });

  it('keeps the sections exactly as the API ordered them', () => {
    service.fetchCategories().subscribe();
    req().flush({
      data: [
        { id: 'c1', slug: 'serums', name: 'Serums', nameAr: 'أمبولات' },
        { id: 'c2', slug: 'creams', name: 'Creams' },
      ],
    });

    expect(service.categories().map((c) => c.id)).toEqual(['c1', 'c2']);
    expect(service.error()).toBeNull();
  });

  it('says the read failed rather than leaving "no sections" as the story', () => {
    // The store handles the failure and still lets it pass through, so callers
    // subscribe with their own no-op - exactly what the pages do.
    const swallow = { error: () => {} };
    service.fetchCategories().subscribe(swallow);
    req().flush(
      { error: { code: 'INTERNAL_ERROR', message: 'انقطع الاتصال بقاعدة البيانات', statusCode: 500 } },
      { status: 500, statusText: 'Internal Server Error' },
    );

    // A facet that never loaded must not be presented as an empty catalogue.
    expect(service.categories()).toEqual([]);
    expect(service.error()).toBe('انقطع الاتصال بقاعدة البيانات');
    expect(service.loading()).toBe(false);
  });

  it('falls back to its own sentence when the failure carries none', () => {
    service.fetchCategories().subscribe({ error: () => {} });
    req().flush({}, { status: 503, statusText: 'Unavailable' });

    expect(service.error()).toBe('تعذّر تحميل الأقسام من الخادم.');
  });

  it('clears the failure when the retry answers', () => {
    service.fetchCategories().subscribe({ error: () => {} });
    req().error(new ProgressEvent('error'));
    expect(service.error()).toBe('تعذّر تحميل الأقسام من الخادم.');

    service.fetchCategories().subscribe();
    const again = req();
    // The retry is a fresh question to the same endpoint, not a cached answer.
    expect(again.request.method).toBe('GET');
    again.flush({ data: [{ id: 'c1', slug: 'serums', name: 'Serums' }] });

    expect(service.error()).toBeNull();
    expect(service.categories().length).toBe(1);
  });
});
