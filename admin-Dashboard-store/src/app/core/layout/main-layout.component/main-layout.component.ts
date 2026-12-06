import { ChangeDetectionStrategy, Component, OnInit, inject } from '@angular/core';
import { AdminStreamService } from '../data-access/admin-stream.service';
import { RouterOutlet } from '@angular/router';
import { HeaderComponent } from '../header.component/header.component';
import { SidebarComponent } from '../sidebar.component/sidebar.component';
import { ToastsComponent } from '../../shared/components/toasts/toasts.component';

@Component({
  selector: 'app-main-layout',
  standalone: true,
  imports: [RouterOutlet, HeaderComponent, SidebarComponent, ToastsComponent],
  templateUrl: './main-layout.component.html',
  styleUrl: './main-layout.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MainLayoutComponent implements OnInit {
  private readonly stream = inject(AdminStreamService);

  ngOnInit(): void {
    this.stream.connect();
  }
}
