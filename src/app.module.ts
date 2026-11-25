import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AppConfigModule } from './config/config.module.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { SettingsModule } from './modules/settings/settings.module.js';
import { AuditModule } from './modules/audit/audit.module.js';
import { NotificationsModule } from './modules/notifications/notifications.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { UsersModule } from './modules/users/users.module.js';
import { InventoryModule } from './modules/inventory/inventory.module.js';
import { CategoriesModule } from './modules/categories/categories.module.js';
import { ProductsModule } from './modules/products/products.module.js';
import { DiscountsModule } from './modules/discounts/discounts.module.js';
import { OffersModule } from './modules/offers/offers.module.js';
import { CouponsModule } from './modules/coupons/coupons.module.js';
import { ShippingModule } from './modules/shipping/shipping.module.js';
import { PricingModule } from './modules/pricing/pricing.module.js';
import { CartModule } from './modules/cart/cart.module.js';
import { OrdersModule } from './modules/orders/orders.module.js';
import { PaymentsModule } from './modules/payments/payments.module.js';
import { CheckoutModule } from './modules/checkout/checkout.module.js';
import { UploadsModule } from './modules/uploads/uploads.module.js';
import { DashboardModule } from './modules/dashboard/dashboard.module.js';
import { SearchModule } from './modules/search/search.module.js';
import { CustomersModule } from './modules/customers/customers.module.js';
import { ReviewsModule } from './modules/reviews/reviews.module.js';
import { JobsModule } from './jobs/jobs.module.js';
import { HealthModule } from './modules/health/health.module.js';
import { RealtimeModule } from './modules/realtime/realtime.module.js';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard.js';
import { RolesGuard } from './common/guards/roles.guard.js';

@Module({
  imports: [
    AppConfigModule,
    PrismaModule,
    RealtimeModule,
    SettingsModule,
    AuditModule,
    NotificationsModule,
    ScheduleModule.forRoot(),
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 100 }]),
    AuthModule,
    UsersModule,
    InventoryModule,
    CategoriesModule,
    ProductsModule,
    DiscountsModule,
    OffersModule,
    CouponsModule,
    ShippingModule,
    PricingModule,
    CartModule,
    OrdersModule,
    PaymentsModule,
    CheckoutModule,
    UploadsModule,
    DashboardModule,
    SearchModule,
    CustomersModule,
    ReviewsModule,
    JobsModule,
    HealthModule,
  ],
  providers: [
    // Order matters: auth resolves the user, then role enforcement runs.
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
})
export class AppModule {}
