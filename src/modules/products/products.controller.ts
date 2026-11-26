import { Controller, Get, Param, Query, UseInterceptors } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CatalogueHttpCacheInterceptor } from '../../common/interceptors/catalogue-http-cache.interceptor.js';
import { ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { Public } from '../../common/decorators/current-user.decorator.js';
import { Lang } from '../../common/decorators/lang.decorator.js';
import type { Lang as LangType } from '../../common/utils/i18n.util.js';
import { ParseUuidOrSlugPipe } from '../../common/pipes/parse-uuid-or-slug.pipe.js';
import { ProductsService } from './products.service.js';
import { ListProductsQueryDto } from './dto/list-products-query.dto.js';
import { PUBLIC_CATALOGUE_THROTTLE, PUBLIC_DETAIL_THROTTLE } from './catalogue-throttle.constants.js';

/**
 * FIN-0003 / RT-0006: public catalogue is cached (s-maxage) but must not be unlimited.
 * Generous per-IP budget covers SSR + SSE inject fan-out without SkipThrottle.
 * FIN-0005: search via `q` shares {@link PUBLIC_SEARCH_THROTTLE} on the list route;
 * admin header search is throttled separately (moderate).
 */

@ApiTags('products')
@Controller('products')
@UseInterceptors(CatalogueHttpCacheInterceptor)
export class ProductsController {
  constructor(private readonly products: ProductsService) {}

  @Public()
  @Get()
  @Throttle(PUBLIC_CATALOGUE_THROTTLE)
  @ApiOperation({ summary: 'List live products (filter/sort/search/paginate)' })
  @ApiQuery({ name: 'lang', required: false, enum: ['ar', 'en'] })
  list(@Query() query: ListProductsQueryDto, @Lang() lang: LangType) {
    return this.products.list(query, lang);
  }

  @Public()
  @Get('sync')
  @Throttle(PUBLIC_CATALOGUE_THROTTLE)
  @ApiOperation({ summary: 'Lightweight catalog sync status for real-time storefront revalidation' })
  sync() {
    return this.products.getLatestCatalogSync();
  }

  @Public()
  @Get('slugs')
  @Throttle(PUBLIC_CATALOGUE_THROTTLE)
  @ApiOperation({ summary: 'All LIVE product slugs (cursor-paginated, for sitemap)' })
  @ApiQuery({ name: 'cursor', required: false, description: 'updatedAt ISO cursor' })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  slugs(
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: string,
  ) {
    const n = limit ? Number.parseInt(limit, 10) : 200;
    return this.products.listSlugs(cursor, Number.isFinite(n) ? n : 200);
  }

  @Public()
  @Get(':idOrSlug')
  @Throttle(PUBLIC_DETAIL_THROTTLE)
  @ApiOperation({ summary: 'Product detail by id (uuid) or slug' })
  @ApiQuery({ name: 'lang', required: false, enum: ['ar', 'en'] })
  detail(
    @Param('idOrSlug', ParseUuidOrSlugPipe) ref: { id?: string; slug?: string },
    @Lang() lang: LangType,
  ) {
    return this.products.getBySlugOrId(ref, lang);
  }

  @Public()
  @Get(':id/recommendations')
  @Throttle(PUBLIC_CATALOGUE_THROTTLE)
  @ApiOperation({ summary: 'Recommended products for a given product id' })
  @ApiQuery({ name: 'lang', required: false, enum: ['ar', 'en'] })
  recommendations(@Param('id') id: string, @Lang() lang: LangType) {
    return this.products.recommendations(id, lang);
  }
}
