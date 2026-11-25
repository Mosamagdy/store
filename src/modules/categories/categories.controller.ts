import { Controller, Get, UseInterceptors } from '@nestjs/common';
import { CatalogueHttpCacheInterceptor } from '../../common/interceptors/catalogue-http-cache.interceptor.js';
import { ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { Public } from '../../common/decorators/current-user.decorator.js';
import { Lang } from '../../common/decorators/lang.decorator.js';
import type { Lang as LangType } from '../../common/utils/i18n.util.js';
import { CategoriesService } from './categories.service.js';

@ApiTags('categories')
@Controller('categories')
@UseInterceptors(CatalogueHttpCacheInterceptor)
export class CategoriesController {
  constructor(private readonly categories: CategoriesService) {}

  @Public()
  @Get()
  @ApiOperation({ summary: 'List active categories with live product counts' })
  @ApiQuery({ name: 'lang', required: false, enum: ['ar', 'en'] })
  list(@Lang() lang: LangType) {
    return this.categories.listPublic(lang);
  }
}
