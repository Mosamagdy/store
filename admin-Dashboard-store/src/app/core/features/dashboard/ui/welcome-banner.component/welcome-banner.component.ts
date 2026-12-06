import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { DatePipe } from '@angular/common';
import { AuthService } from '../../../../services/auth.service';

/**
 * Greeting strip. The name is the signed-in admin from `AuthService` (the token
 * subject the API already authenticated), not a hard-coded "Admin", and the only
 * extra line is the server timestamp of the figures below — which is a fact about
 * the data, not a decoration.
 */
@Component({
  selector: 'app-welcome-banner',
  standalone: true,
  imports: [DatePipe],
  templateUrl: './welcome-banner.component.html',
  styleUrl: './welcome-banner.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WelcomeBannerComponent {
  private readonly auth = inject(AuthService);

  readonly generatedAt = input<string | null>(null);
  readonly periodDays = input<number>(30);
  readonly loading = input<boolean>(false);

  readonly userName = this.auth.userDisplayName;
  readonly userRole = this.auth.userRoleArabic;

  /** Arabic weekday/month names for Cairo-localised reading of the admin's day. */
  readonly currentDate = new Intl.DateTimeFormat('ar-EG', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(new Date());

  readonly hasFreshness = computed(() => this.generatedAt() !== null);
}
