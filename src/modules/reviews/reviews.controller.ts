import { Controller, Get, Post, Body, Query } from '@nestjs/common';
import { ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { Public, CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { ReviewsService } from './reviews.service.js';
import { CreateReviewDto } from './dto/create-review.dto.js';

@ApiTags('reviews')
@Controller('reviews')
export class ReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  @Public()
  @Get()
  @ApiOperation({ summary: 'List published product or store reviews' })
  @ApiQuery({ name: 'productId', required: false, description: 'Product ID or Slug' })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  list(
    @Query('productId') productId?: string,
    @Query('limit') limit?: number,
  ) {
    return this.reviews.list(productId, limit ? Number(limit) : 20);
  }

  @Public()
  @Post()
  @ApiOperation({ summary: 'Submit a new product review (guest or logged-in)' })
  create(
    @Body() dto: CreateReviewDto,
    @CurrentUser() user?: { id: string; email: string; name?: string },
  ) {
    return this.reviews.create(dto, user);
  }
}
