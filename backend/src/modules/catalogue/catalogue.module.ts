import { Global, Module } from '@nestjs/common';
import { CatalogueCacheService } from './catalogue-cache.service.js';

@Global()
@Module({
  providers: [CatalogueCacheService],
  exports: [CatalogueCacheService],
})
export class CatalogueModule {}