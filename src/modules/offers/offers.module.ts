import { Module } from '@nestjs/common';
import { OfferEvaluatorService } from './offer-evaluator.service.js';
import { OffersService } from './offers.service.js';
import { OffersController } from './offers.controller.js';
import { AdminOffersController } from './admin-offers.controller.js';

@Module({
  controllers: [OffersController, AdminOffersController],
  providers: [OfferEvaluatorService, OffersService],
  exports: [OfferEvaluatorService, OffersService],
})
export class OffersModule {}
