import { Module } from '@nestjs/common';
import { InventoryService } from './inventory.service.js';
import { StockLedgerService } from './stock-ledger.service.js';
import { StockReservationService } from './stock-reservation.service.js';
import { AdminInventoryController } from './admin-inventory.controller.js';

@Module({
  controllers: [AdminInventoryController],
  providers: [InventoryService, StockLedgerService, StockReservationService],
  exports: [StockReservationService, StockLedgerService, InventoryService],
})
export class InventoryModule {}
