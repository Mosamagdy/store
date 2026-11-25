import { Module } from '@nestjs/common';
import { SearchService } from './search.service.js';
import { AdminSearchController } from './admin-search.controller.js';

@Module({
  controllers: [AdminSearchController],
  providers: [SearchService],
  exports: [SearchService],
})
export class SearchModule {}
