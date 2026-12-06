import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { of } from 'rxjs';
import { ForgotPasswordComponent } from './forgot-password.component';
import { AuthService } from '../../../services/auth.service';

describe('ForgotPasswordComponent (QA-0077)', () => {
  let component: ForgotPasswordComponent;
  let fixture: ComponentFixture<ForgotPasswordComponent>;
  let endSession: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    endSession = vi.fn().mockReturnValue(of(void 0));

    await TestBed.configureTestingModule({
      imports: [ForgotPasswordComponent],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: AuthService,
          useValue: {
            currentUser: () => ({ email: 'admin@elixir.test' }),
            isAuthenticated: () => true,
            changePassword: () => of({ data: { updated: true } }),
            endSession,
            clearAuth: vi.fn(),
          },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(ForgotPasswordComponent);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('calls endSession after password change so refresh cookie is cleared', async () => {
    component.resetForm.setValue({
      email: 'admin@elixir.test',
      currentPassword: 'OldPass123',
      newPassword: 'NewPass123',
      confirmNewPassword: 'NewPass123',
    });

    component.onSubmit();
    await fixture.whenStable();

    expect(endSession).toHaveBeenCalledTimes(1);
    expect(component.successMessage()).toBeTruthy();
  });
});
