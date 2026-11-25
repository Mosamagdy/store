import { Module } from '@nestjs/common';
import { OfferEvaluatorService } from './offer-evaluator.service.js';
import { OfferUsageService } from './offer-usage.service.js';
import { OffersService } from './offers.service.js';
import { OffersController } from './offers.controller.js';
import { AdminOffersController } from './admin-offers.controller.js';

@Module({
  controllers: [OffersController, AdminOffersController],
  providers: [OfferEvaluatorService, OfferUsageService, OffersService],
  exports: [OfferEvaluatorService, OfferUsageService, OffersService],
})
export class OffersModule {}
