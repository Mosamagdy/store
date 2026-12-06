import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { SettingsComponent } from './settings.component';
import { environment } from '../../../../../environments/environment';

const SETTINGS_URL = `${environment.apiUrl}/admin/settings`;
const ZONES_URL = `${environment.apiUrl}/admin/shipping/zones`;

/** The document `GET /admin/settings` answers, in the keys `settings.keys.ts` declares. */
const SERVER_SETTINGS = {
  'store.name': 'معامل إكسير',
  'store.currency': 'EGP',
  'pricing.vatPercent': 14,
  'shipping.freeShippingThresholdCents': 500000,
  'orders.expiryMinutes': 45,
  'store.maintenanceMode': true,
};

function zoneFixture(over: Record<string, unknown> = {}): any {
  return {
    code: 'CAI',
    nameAr: 'القاهرة',
    nameEn: 'Cairo',
    shippingCostCents: 5000,
    freeOverCents: 500000,
    etaMinDays: 1,
    etaMaxDays: 3,
    isActive: true,
    ...over,
  };
}

describe('SettingsComponent', () => {
  let fixture: ComponentFixture<SettingsComponent>;
  let component: SettingsComponent;
  let httpMock: HttpTestingController;
  let el: HTMLElement;

  const settingsReq = () => httpMock.expectOne((r) => r.url === SETTINGS_URL);
  const zonesReq = () => httpMock.expectOne((r) => r.url === ZONES_URL);

  /** `expectOne` removes the request from the queue, so the same object is
   * handed back here to be answered rather than demanded twice. */
  function answerSettings(req: ReturnType<typeof settingsReq>, data: Record<string, unknown> = SERVER_SETTINGS): void {
    req.flush({ data, meta: undefined });
    fixture.detectChanges();
  }

  function answerZones(req: ReturnType<typeof zonesReq>, zones: any[] = []): void {
    req.flush({ data: zones, meta: undefined });
    fixture.detectChanges();
  }

  /** Opens the page and answers both reads with what the server has. */
  function open(zones: any[] = [zoneFixture()]): void {
    fixture.detectChanges();
    answerSettings(settingsReq());
    answerZones(zonesReq(), zones);
  }

  const saveButton = () =>
    el.querySelector<HTMLButtonElement>('.card-actions button');

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [SettingsComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();

    fixture = TestBed.createComponent(SettingsComponent);
    component = fixture.componentInstance;
    el = fixture.nativeElement as HTMLElement;
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    // Anything a test deliberately left hanging is answered before `verify`,
    // so a failure always points at a request the assertions missed.
    httpMock.match(() => true).forEach((r) => r.flush({ data: [] }));
    httpMock.verify();
    vi.restoreAllMocks();
  });

  it('asks for the settings document and the zones once each', () => {
    fixture.detectChanges();

    const settings = settingsReq();
    expect(settings.request.method).toBe('GET');
    const zones = zonesReq();
    expect(zones.request.method).toBe('GET');

    answerSettings(settings);
    answerZones(zones);
  });

  it('shows nothing invented before the server answers', () => {
    fixture.detectChanges();

    // The page used to open on `معامل ومستودع إكسير الطبي`, `support@exirlabs.com`
    // and a 14% VAT written into the code - values no admin had ever saved.
    expect(component.storeName()).toBe('');
    expect(component.storeCurrency()).toBe('');
    expect(component.vatPercent()).toBeNull();
    expect(component.freeShippingThreshold()).toBeNull();
    expect(component.orderExpiryMinutes()).toBeNull();
    expect(component.maintenanceMode()).toBe(false);
    // And a form that has never seen the truth may not overwrite it.
    expect(component.canSaveGeneral()).toBe(false);
  });

  it('fills the form from the settings document, in the units the admin reads', () => {
    open();

    expect(component.storeName()).toBe('معامل إكسير');
    expect(component.storeCurrency()).toBe('EGP');
    expect(component.vatPercent()).toBe(14);
    // The database keeps cents; the field is in pounds.
    expect(component.freeShippingThreshold()).toBe(5000);
    expect(component.orderExpiryMinutes()).toBe(45);
    expect(component.maintenanceMode()).toBe(true);
    expect(component.canSaveGeneral()).toBe(true);
  });

  it('saves the six keys the settings API accepts, and no others', () => {
    open();

    component.storeName.set('مستودع إكسير المركزي');
    component.vatPercent.set(0);
    component.freeShippingThreshold.set(300);
    component.orderExpiryMinutes.set(60);
    component.maintenanceMode.set(false);
    component.saveGeneralSettings();

    const req = httpMock.expectOne((r) => r.url === SETTINGS_URL && r.method === 'PUT');
    // The old payload sent `store.nameAr`, `support.email`, `support.phone` and
    // `shipping.freeThresholdCents`; the controller drops keys it does not know,
    // so those saves changed nothing while the page said they did.
    expect(Object.keys(req.request.body.settings).sort()).toEqual(
      [
        'orders.expiryMinutes',
        'pricing.vatPercent',
        'shipping.freeShippingThresholdCents',
        'store.currency',
        'store.maintenanceMode',
        'store.name',
      ].sort(),
    );
    expect(req.request.body.settings['store.name']).toBe('مستودع إكسير المركزي');
    expect(req.request.body.settings['pricing.vatPercent']).toBe(0);
    expect(req.request.body.settings['shipping.freeShippingThresholdCents']).toBe(30000);
    expect(req.request.body.settings['orders.expiryMinutes']).toBe(60);
    expect(req.request.body.settings['store.maintenanceMode']).toBe(false);
    req.flush({ data: SERVER_SETTINGS });
  });

  it('locks the save button while the settings read has failed', () => {
    fixture.detectChanges();
    answerZones(zonesReq());
    settingsReq().flush(
      { error: { code: 'INTERNAL_ERROR', message: 'تعذّر الوصول إلى الإعدادات', statusCode: 500 } },
      { status: 500, statusText: 'Internal Server Error' },
    );
    fixture.detectChanges();

    expect(el.querySelector('[role="alert"]')?.textContent).toContain(
      'تعذّر الوصول إلى الإعدادات',
    );
    expect(component.canSaveGeneral()).toBe(false);
    expect(saveButton()?.disabled).toBe(true);
  });

  it('writes again through the retry instead of leaving the form dead', () => {
    fixture.detectChanges();
    answerZones(zonesReq());
    settingsReq().error(new ProgressEvent('error'));
    fixture.detectChanges();

    expect(component.settingsError()).toBe('تعذّر تحميل إعدادات المتجر من الخادم.');

    const retry = el.querySelector<HTMLButtonElement>('[role="alert"] .link-btn');
    retry?.click();
    fixture.detectChanges();

    // A retry reloads what the page reads on open: the document and the zones.
    answerZones(zonesReq());
    const again = settingsReq();
    expect(again.request.method).toBe('GET');
    answerSettings(again);
    expect(component.settingsError()).toBeNull();
    expect(component.storeName()).toBe('معامل إكسير');
  });

  it('lists the shipping zones exactly as the zone API returns them', () => {
    open([zoneFixture(), zoneFixture({ code: 'GZ', nameAr: 'الجيزة' })]);
    component.activeTab.set('shipping');
    fixture.detectChanges();

    const rows = el.querySelectorAll('.table-container tbody tr');
    expect(rows.length).toBe(2);
    expect(rows[1].textContent).toContain('الجيزة');
  });

  it('names a failed zones read instead of claiming the store has no zones', () => {
    fixture.detectChanges();
    answerSettings(settingsReq());
    zonesReq().error(new ProgressEvent('error'));
    component.activeTab.set('shipping');
    fixture.detectChanges();

    expect(component.zones()).toEqual([]);
    expect(el.textContent).toContain('تعذّر تحميل مناطق الشحن من الخادم.');
    expect(el.textContent).not.toContain('لا توجد نطاقات شحن مسجلة.');
  });

  it('sends the zone to the API and reads the list back after deleting', () => {
    open();
    vi.spyOn(window, 'confirm').mockReturnValue(true);

    component.deleteZone(zoneFixture());

    const del = httpMock.expectOne(`${ZONES_URL}/CAI`);
    expect(del.request.method).toBe('DELETE');
    del.flush({});

    // The re-read replaces the table; the row is gone because the server says so.
    const reread = zonesReq();
    answerZones(reread, []);
    expect(component.zones()).toEqual([]);
  });

  it('sends nothing when the admin cancels the deletion', () => {
    open();
    vi.spyOn(window, 'confirm').mockReturnValue(false);

    component.deleteZone(zoneFixture());

    expect(httpMock.match((r) => r.method === 'DELETE').length).toBe(0);
    expect(component.zones().length).toBe(1);
  });
});
