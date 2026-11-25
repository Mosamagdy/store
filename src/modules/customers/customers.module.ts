import { Module } from '@nestjs/common';
import { CustomersService } from './customers.service.js';
import { AdminCustomersController } from './admin-customers.controller.js';

@Module({
  controllers: [AdminCustomersController],
  providers: [CustomersService],
})
export class CustomersModule {}
