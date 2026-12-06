import { ComponentFixture, TestBed } from '@angular/core/testing';
import { OversellingGuardComponent } from './overselling-guard.component';

describe('OversellingGuardComponent', () => {
  let component: OversellingGuardComponent;
  let fixture: ComponentFixture<OversellingGuardComponent>;

  const text = () => (fixture.nativeElement as HTMLElement).textContent ?? '';

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [OversellingGuardComponent] });
    fixture = TestBed.createComponent(OversellingGuardComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('explains the guard that the server really enforces', () => {
    expect(component).toBeTruthy();
    expect(text()).toContain('Anti-Overselling Guard');
    // The claim is about `availableStock`, which is the column the backend checks.
    expect(text()).toContain('availableStock');
  });

  it('renders no fake telemetry and no dead switch', () => {
    // This banner once displayed a warehouse temperature, a humidity reading and
    // an on/off toggle. The API has no sensor feed and no guard flag, so the
    // numbers were decoration that could never change.
    const el = fixture.nativeElement as HTMLElement;
    expect(text()).not.toContain('°C');
    expect(text()).not.toContain('مطابقة');
    expect(el.querySelector('.toggle-link-btn')).toBeNull();
    // No interactive control at all: nothing here can be switched off.
    expect(el.querySelectorAll('input, button, select').length).toBe(0);
  });
});
