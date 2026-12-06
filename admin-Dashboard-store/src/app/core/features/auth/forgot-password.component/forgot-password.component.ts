import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import {
  AbstractControl,
  FormBuilder,
  FormGroup,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../../../services/auth.service';
import { HttpErrorResponse } from '@angular/common/http';
import { switchMap } from 'rxjs';

export function newPasswordsMatchValidator(
  control: AbstractControl
): ValidationErrors | null {
  const newPassword = control.get('newPassword')?.value;
  const confirmNewPassword = control.get('confirmNewPassword')?.value;

  if (newPassword && confirmNewPassword && newPassword !== confirmNewPassword) {
    return { passwordMismatch: true };
  }
  return null;
}

@Component({
  selector: 'app-forgot-password',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, RouterLink],
  templateUrl: './forgot-password.component.html',
  styleUrl: './forgot-password.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ForgotPasswordComponent {
  private readonly fb = inject(FormBuilder);
  private readonly authService = inject(AuthService);
  private readonly router = inject(Router);

  readonly resetForm: FormGroup = this.fb.group(
    {
      email: [
        this.authService.currentUser()?.email || '',
        [Validators.required, Validators.email],
      ],
      currentPassword: ['', [Validators.required]],
      newPassword: [
        '',
        [Validators.required, Validators.minLength(8), Validators.maxLength(72)],
      ],
      confirmNewPassword: ['', [Validators.required]],
    },
    { validators: newPasswordsMatchValidator }
  );

  readonly isLoading = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(null);
  readonly successMessage = signal<string | null>(null);

  readonly showCurrentPassword = signal<boolean>(false);
  readonly showNewPassword = signal<boolean>(false);
  readonly showConfirmPassword = signal<boolean>(false);

  toggleCurrentVisibility(): void {
    this.showCurrentPassword.update((v) => !v);
  }

  toggleNewVisibility(): void {
    this.showNewPassword.update((v) => !v);
  }

  toggleConfirmVisibility(): void {
    this.showConfirmPassword.update((v) => !v);
  }

  onSubmit(): void {
    if (this.resetForm.invalid) {
      this.resetForm.markAllAsTouched();
      return;
    }

    this.isLoading.set(true);
    this.errorMessage.set(null);
    this.successMessage.set(null);

    const { email, currentPassword, newPassword } = this.resetForm.value;

    // If user is already authenticated with a valid token, change directly
    if (this.authService.isAuthenticated()) {
      this.executePasswordChange(currentPassword, newPassword);
      return;
    }

    // If not currently logged in, authenticate first with currentPassword then change to newPassword
    this.authService
      .login({
        email: email.trim().toLowerCase(),
        password: currentPassword,
      })
      .pipe(
        switchMap(() =>
          this.authService.changePassword({
            currentPassword,
            newPassword,
          })
        )
      )
      .subscribe({
        next: () => {
          this.handleSuccess();
        },
        error: (error: HttpErrorResponse) => {
          this.isLoading.set(false);
          this.handleError(error);
        },
      });
  }

  private executePasswordChange(currentPassword: string, newPassword: string): void {
    this.authService
      .changePassword({
        currentPassword,
        newPassword,
      })
      .subscribe({
        next: () => {
          this.handleSuccess();
        },
        error: (error: HttpErrorResponse) => {
          this.isLoading.set(false);
          this.handleError(error);
        },
      });
  }

  private handleSuccess(): void {
    this.isLoading.set(false);
    this.successMessage.set(
      'تم تحديث كلمة المرور في قاعدة البيانات بنجاح! تم إنهاء الجلسات السابقة لدواعي الأمان، جاري تحويلك لتسجيل الدخول...'
    );
    // QA-0077: revoke refresh cookie via logout API + clear memory, then require re-login.
    this.authService.endSession().subscribe({
      next: () => {
        setTimeout(() => {
          this.router.navigate(['/login']);
        }, 2500);
      },
      error: () => {
        this.authService.clearAuth();
        this.router.navigate(['/login']);
      },
    });
  }

  private handleError(error: HttpErrorResponse): void {
    if (error.status === 0) {
      this.errorMessage.set(
        'تعذر الاتصال بخادم إكسير. يرجى التأكد من تشغيل الباك إند (http://localhost:3000).'
      );
      return;
    }

    if (error.status === 401) {
      this.errorMessage.set(
        'كلمة المرور الحالية أو البريد الإلكتروني غير صحيح. يرجى التحقق وإعادة المحاولة.'
      );
      return;
    }

    const backendError = error.error?.error;
    if (backendError?.message) {
      if (backendError.message === 'Current password is incorrect') {
        this.errorMessage.set('كلمة المرور الحالية غير صحيحة.');
        return;
      }
      this.errorMessage.set(backendError.message);
      return;
    }

    this.errorMessage.set(
      'حدث خطأ أثناء محاولة تعديل كلمة المرور. يرجى المحاولة لاحقاً.'
    );
  }
}
