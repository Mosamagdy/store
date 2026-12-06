import { Routes } from '@angular/router';
import {
  authGuardGuard,
  guestGuardGuard,
} from './core/guards/auth.guard-guard';

export const routes: Routes = [
  {
    path: 'login',
    canActivate: [guestGuardGuard],
    loadComponent: () =>
      import('./core/features/auth/login.component/login.component').then(
        (m) => m.LoginComponent
      ),
  },
  {
    path: 'forgot-password',
    canActivate: [guestGuardGuard],
    loadComponent: () =>
      import(
        './core/features/auth/forgot-password.component/forgot-password.component'
      ).then((m) => m.ForgotPasswordComponent),
  },
  {
    path: 'register',
    redirectTo: 'login',
    pathMatch: 'full',
  },
  {
    path: '',
    canActivate: [authGuardGuard],
    loadComponent: () =>
      import('./core/layout/main-layout.component/main-layout.component').then(
        (m) => m.MainLayoutComponent
      ),
    children: [
      {
        path: '',
        redirectTo: 'inventory',
        pathMatch: 'full',
      },
      {
        path: 'inventory',
        loadComponent: () =>
          import(
            './core/features/inventory/inventory.component/inventory.component'
          ).then((m) => m.InventoryComponent),
      },
      {
        path: 'dashboard',
        loadComponent: () =>
          import(
            './core/features/dashboard/dashboard.component/dashboard.component'
          ).then((m) => m.DashboardComponent),
      },
      {
        path: 'products',
        loadComponent: () =>
          import(
            './core/features/products/products.component/products.component'
          ).then((m) => m.ProductsComponent),
      },
      {
        path: 'orders',
        loadComponent: () =>
          import(
            './core/features/orders/orders.component/orders.component'
          ).then((m) => m.OrdersComponent),
      },
      {
        path: 'discounts',
        loadComponent: () =>
          import(
            './core/features/discounts/discounts.component'
          ).then((m) => m.DiscountsComponent),
      },
      {
        path: 'customers',
        loadComponent: () =>
          import(
            './core/features/customers/customers.component/customers.component'
          ).then((m) => m.CustomersComponent),
      },
      {
        path: 'reports',
        loadComponent: () =>
          import(
            './core/features/reports/reports.component/reports.component'
          ).then((m) => m.ReportsComponent),
      },
      {
        path: 'settings',
        loadComponent: () =>
          import(
            './core/features/settings/settings.component/settings.component'
          ).then((m) => m.SettingsComponent),
      },
    ],
  },
  {
    path: '**',
    redirectTo: 'inventory',
  },
];
