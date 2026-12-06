import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import {
  FormBuilder,
  FormGroup,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AuthService } from '../../../services/auth.service';
import { HttpErrorResponse } from '@angular/common/http';
import { environment } from '../../../../../environments/environment';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, RouterLink],
  templateUrl: './login.component.html',
  styleUrl: './login.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LoginComponent implements OnInit {
  private readonly fb = inject(FormBuilder);
  private readonly authService = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  readonly loginForm: FormGroup = this.fb.group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', [Validators.required, Validators.minLength(8)]],
    rememberMe: [false],
  });

  readonly isLoading = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(null);
  readonly showPassword = signal<boolean>(false);

  ngOnInit(): void {
    const unauthorizedReason = this.route.snapshot.queryParams['unauthorized'];
    if (unauthorizedReason === 'not-admin') {
      this.errorMessage.set(
        'ليس لديك صلاحية للدخول إلى لوحة التحكم الإدارية. هذه البوابة مخصصة للمسؤولين فقط.'
      );
    }
  }

  togglePasswordVisibility(): void {
    this.showPassword.update((val) => !val);
  }

  onSubmit(): void {
    if (this.loginForm.invalid) {
      this.loginForm.markAllAsTouched();
      return;
    }

    this.isLoading.set(true);
    this.errorMessage.set(null);

    const { email, password } = this.loginForm.value;

    this.authService
      .login({
        email: email.trim().toLowerCase(),
        password,
      })
      .subscribe({
        next: (response) => {
          this.isLoading.set(false);

          const userRole = response.data?.user?.role;
          if (userRole !== 'ADMIN' && userRole !== 'STAFF') {
            this.authService.clearAuth();
            this.errorMessage.set(
              'ليس لديك صلاحية للدخول إلى لوحة التحكم الإدارية. هذه البوابة مخصصة للمسؤولين فقط.'
            );
            return;
          }

          const returnUrl =
            this.route.snapshot.queryParams['returnUrl'] || '/inventory';
          this.router.navigateByUrl(returnUrl);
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
        `تعذر الاتصال بخادم إكسير. يرجى التأكد من تشغيل الباك إند (${environment.apiUrl}).`
      );
      return;
    }

    const backendError = error.error?.error;
    if (backendError) {
      if (backendError.code === 'UNAUTHORIZED' || error.status === 401) {
        if (backendError.message === 'Account is disabled') {
          this.errorMessage.set(
            'هذا الحساب معطل مؤقتاً. يرجى مراجعة إدارة المعمل والمستودع.'
          );
        } else {
          this.errorMessage.set(
            'بيانات الدخول غير صحيحة. يرجى التأكد من البريد الإلكتروني وكلمة المرور.'
          );
        }
        return;
      }

      if (backendError.message) {
        this.errorMessage.set(backendError.message);
        return;
      }
    }

    this.errorMessage.set(
      'حدث خطأ غير متوقع أثناء تسجيل الدخول. يرجى المحاولة لاحقاً.'
    );
  }
}
