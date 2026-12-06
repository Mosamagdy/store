import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { GlobalSearchService } from './global-search.service';
import { environment } from '../../../../environments/environment';
import type { SearchHit } from '../../models/interfaces/search.interface';

const URL = `${environment.apiUrl}/admin/search`;
const DEBOUNCE = 250;

function hitFixture(partial: Partial<SearchHit> = {}): SearchHit {
  return {
    id: 'p-1',
    type: 'PRODUCT',
    title: 'سيروم فيتامين سي',
    subtitle: 'EXR-SRM-008 · LIVE',
    route: '/products?q=EXR-SRM-008',
    ...partial,
  };
}

describe('GlobalSearchService', () => {
  let service: GlobalSearchService;
  let httpMock: HttpTestingController;
  let router: Router;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    });
    service = TestBed.inject(GlobalSearchService);
    httpMock = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const pendingSearches = (): number => httpMock.match((r) => r.url === URL).length;

  /**
   * Matches by path only: the request carries `?q=&perType=`, and a string
   * expectation would have to repeat every parameter the service just changed.
   */
  const searchReq = () => httpMock.expectOne((r) => r.url === URL);

  /** Types a term and moves the clock past the debounce window. */
  function typeAndWait(term: string): void {
    service.search(term);
    vi.advanceTimersByTime(DEBOUNCE);
  }

  it('never asks the server for a term shorter than two characters', () => {
    vi.useFakeTimers();
    typeAndWait('a');

    expect(pendingSearches()).toBe(0);
    expect(service.tooShort()).toBe(true);
    // The panel still opens: "keep typing" is information, not an empty result.
    expect(service.open()).toBe(true);
    expect(service.searching()).toBe(false);
  });

  it('waits out the debounce, then sends the trimmed term with perType', () => {
    vi.useFakeTimers();
    service.search('  vitamin  ');

    // Nothing leaves the browser during the pause.
    expect(pendingSearches()).toBe(0);

    vi.advanceTimersByTime(DEBOUNCE);
    const req = searchReq();
    expect(req.request.params.get('q')).toBe('vitamin');
    expect(req.request.params.get('perType')).toBe('5');
    expect(service.searching()).toBe(true);

    req.flush({
      data: [hitFixture()],
      meta: { query: 'vitamin', total: 1, perType: 5 },
    });

    expect(service.hits()).toHaveLength(1);
    expect(service.meta()?.total).toBe(1);
    expect(service.searching()).toBe(false);
    expect(service.isEmpty()).toBe(false);
  });

  it('collapses fast typing into a single request for the last term', () => {
    vi.useFakeTimers();
    service.search('vit');
    vi.advanceTimersByTime(100);
    service.search('vita');
    vi.advanceTimersByTime(100);
    service.search('vitamin');
    vi.advanceTimersByTime(DEBOUNCE);

    // `match` consumes what it counts, so the single surviving request is taken
    // first and the emptiness of the queue proves nothing else was sent.
    const req = searchReq();
    expect(req.request.params.get('q')).toBe('vitamin');
    req.flush({ data: [hitFixture()], meta: { query: 'vitamin', total: 1, perType: 5 } });
    expect(pendingSearches()).toBe(0);
    expect(service.meta()?.query).toBe('vitamin');
  });

  it('reports an answered search with no matches as empty, not as an error', () => {
    vi.useFakeTimers();
    typeAndWait('zzzz');
    searchReq().flush({
      data: [],
      meta: { query: 'zzzz', total: 0, perType: 5 },
    });

    expect(service.isEmpty()).toBe(true);
    expect(service.error()).toBeNull();
  });

  it('keeps the server failure message instead of pretending there are no results', () => {
    vi.useFakeTimers();
    typeAndWait('vitamin');
    searchReq().flush(
      { error: { code: 'THROTTLED', message: 'عدد كبير من الطلبات، حاول بعد قليل', statusCode: 429 } },
      { status: 429, statusText: 'Too Many Requests' },
    );

    expect(service.error()).toBe('عدد كبير من الطلبات، حاول بعد قليل');
    expect(service.isEmpty()).toBe(false);
    expect(service.hits()).toEqual([]);
  });

  it('falls back to its own message when the failure carries none', () => {
    vi.useFakeTimers();
    typeAndWait('vitamin');
    searchReq().error(new ProgressEvent('error'));

    expect(service.error()).toBe('تعذّر تنفيذ البحث، تحقق من الاتصال.');
  });

  it('does not send a term the DTO would reject as too long', () => {
    vi.useFakeTimers();
    typeAndWait('x'.repeat(121));

    expect(pendingSearches()).toBe(0);
    expect(service.tooLong()).toBe(true);
  });

  it('navigates to the route the server attached to the hit', () => {
    vi.useFakeTimers();
    const navigate = vi.spyOn(router, 'navigateByUrl');
    typeAndWait('vitamin');
    searchReq().flush({
      data: [hitFixture()],
      meta: { query: 'vitamin', total: 1, perType: 5 },
    });

    service.select(service.hits()[0]);

    expect(navigate).toHaveBeenCalledWith('/products?q=EXR-SRM-008');
    expect(service.open()).toBe(false);
  });

  it('drops everything on reset so a closed panel cannot reopen with old hits', () => {
    vi.useFakeTimers();
    typeAndWait('vitamin');
    searchReq().flush({
      data: [hitFixture()],
      meta: { query: 'vitamin', total: 1, perType: 5 },
    });

    service.reset();

    expect(service.term()).toBe('');
    expect(service.hits()).toEqual([]);
    expect(service.open()).toBe(false);
  });

  it('keeps the panel closed while the box is empty', () => {
    service.openPanel();
    expect(service.open()).toBe(false);

    // A click back into a box that still holds a term reopens the last answer.
    vi.useFakeTimers();
    typeAndWait('vi');
    searchReq().flush({ data: [], meta: { query: 'vi', total: 0, perType: 5 } });
    service.close();
    service.openPanel();
    expect(service.open()).toBe(true);
  });
});
