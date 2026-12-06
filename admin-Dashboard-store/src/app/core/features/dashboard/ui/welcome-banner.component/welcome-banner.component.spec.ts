import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { WelcomeBannerComponent } from './welcome-banner.component';
import { AuthService } from '../../../../services/auth.service';

describe('WelcomeBannerComponent', () => {
  let fixture: ComponentFixture<WelcomeBannerComponent>;
  let el: HTMLElement;
  let auth: AuthService;

  function render(inputs: Partial<{ generatedAt: string | null; periodDays: number; loading: boolean }> = {}): void {
    fixture = TestBed.createComponent(WelcomeBannerComponent);
    fixture.componentRef.setInput('generatedAt', inputs.generatedAt ?? null);
    fixture.componentRef.setInput('periodDays', inputs.periodDays ?? 30);
    fixture.componentRef.setInput('loading', inputs.loading ?? false);
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
  }

  beforeEach(async () => {
    await TestBed.resetTestingModule()
      .configureTestingModule({
        imports: [WelcomeBannerComponent],
        // The banner reads the signed-in admin from AuthService, which needs HTTP
        // and the Router to exist even when it never calls them.
        providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
      })
      .compileComponents();
    auth = TestBed.inject(AuthService);
  });

  it('greets the signed-in admin by the name the API returned', () => {
    auth.currentUser.set({ id: 'u1', email: 'head@lab.eg', role: 'ADMIN', isGuest: false, name: 'هدى مصطفى' });
    render();
    expect(el.querySelector('.welcome-banner__name')?.textContent?.trim()).toBe('هدى مصطفى');
    expect(el.textContent).toContain('مدير النظام المعملي');
  });

  it('falls back to the account identity when no display name is stored', () => {
    auth.currentUser.set({ id: 'u1', email: 'head@lab.eg', role: 'ADMIN', isGuest: false, name: null });
    render();
    // Never the old hard-coded "Admin": the greeting must belong to a real account.
    expect(el.querySelector('.welcome-banner__name')?.textContent?.trim()).toBe('head');
  });

  it('shows the data stamp only when the API supplied one', () => {
    render({ periodDays: 7 });
    expect(el.querySelector('.welcome-banner__fresh')).toBeNull();

    render({ generatedAt: '2026-11-09T10:30:00.000Z', periodDays: 7 });
    const fresh = el.querySelector('.welcome-banner__fresh')?.textContent ?? '';
    expect(fresh).toContain('الأرقام كما من');
    expect(fresh).toContain('آخر 7 يوماً');
  });

  it('says it is refreshing instead of quoting a stale stamp', () => {
    render({ generatedAt: '2026-11-09T10:30:00.000Z', loading: true });
    expect(el.querySelector('[role="status"]')?.textContent).toContain('جارٍ تحديث المؤشرات');
  });
});
