import { Component, inject, signal } from '@angular/core';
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

export function passwordsMatchValidator(control: AbstractControl): ValidationErrors | null {
  const password = control.get('password')?.value;
  const confirmPassword = control.get('confirmPassword')?.value;

  if (password && confirmPassword && password !== confirmPassword) {
    return { passwordMismatch: true };
  }
  return null;
}

@Component({
  selector: 'app-register',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, RouterLink],
  templateUrl: './register.component.html',
  styleUrl: './register.component.css',
})
export class RegisterComponent {
  private readonly fb = inject(FormBuilder);
  private readonly authService = inject(AuthService);
  private readonly router = inject(Router);

  readonly registerForm: FormGroup = this.fb.group(
    {
      name: ['', [Validators.maxLength(120)]],
      email: ['', [Validators.required, Validators.email]],
      password: [
        '',
        [Validators.required, Validators.minLength(8), Validators.maxLength(72)],
      ],
      confirmPassword: ['', [Validators.required]],
      agreeTerms: [false, [Validators.requiredTrue]],
    },
    { validators: passwordsMatchValidator }
  );

  readonly isLoading = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(null);
  readonly successMessage = signal<string | null>(null);
  readonly showPassword = signal<boolean>(false);
  readonly showConfirmPassword = signal<boolean>(false);

  togglePasswordVisibility(): void {
    this.showPassword.update((val) => !val);
  }

  toggleConfirmPasswordVisibility(): void {
    this.showConfirmPassword.update((val) => !val);
  }

  onSubmit(): void {
    if (this.registerForm.invalid) {
      this.registerForm.markAllAsTouched();
      return;
    }

    this.isLoading.set(true);
    this.errorMessage.set(null);
    this.successMessage.set(null);

    const { name, email, password } = this.registerForm.value;

    this.authService
      .register({
        name: name?.trim() || undefined,
        email: email.trim().toLowerCase(),
        password,
      })
      .subscribe({
        next: (_response) => {
          this.isLoading.set(false);
          this.successMessage.set(
            'تم إنشاء الحساب المعملي بنجاح! جاري تحويلك إلى لوحة التحكم...'
          );
          setTimeout(() => {
            this.router.navigate(['/inventory']);
          }, 1500);
        },
        error: (error: HttpErrorResponse) => {
          this.isLoading.set(false);
          this.handleError(error);
        },
      });
  }

  private handleError(error: HttpErrorResponse): void {
    if (error.status === 0) {
      this.errorMessage.set(
        'تعذر الاتصال بخادم إكسير. يرجى التأكد من تشغيل خادم الباك إند.'
      );
      return;
    }

    if (error.status === 409) {
      this.errorMessage.set(
        'هذا البريد الإلكتروني مسجل مسبقاً. يمكنك تسجيل الدخول بدلاً من ذلك.'
      );
      return;
    }

    const backendError = error.error?.error;
    if (backendError) {
      if (backendError.code === 'VALIDATION_FAILED' && backendError.details) {
        if (Array.isArray(backendError.details)) {
          const detailMsgs = backendError.details
            .map((d: any) => (typeof d === 'string' ? d : d.message || JSON.stringify(d)))
            .join(' · ');
          this.errorMessage.set(`فشل التحقق: ${detailMsgs}`);
          return;
        }
      }

      if (backendError.message) {
        this.errorMessage.set(backendError.message);
        return;
      }
    }

    this.errorMessage.set(
      'حدث خطأ أثناء محاولة إنشاء الحساب. يرجى التحقق من المدخلات والمحاولة ثانية.'
    );
  }
}
