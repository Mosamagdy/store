import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { CustomersService } from './customers.service.js';
import { ListCustomersQueryDto } from './dto/list-customers-query.dto.js';

@ApiTags('customers')
@ApiBearerAuth()
@Controller('admin/customers')
@Roles(Role.ADMIN)
export class AdminCustomersController {
  constructor(private readonly customers: CustomersService) {}

  @Get()
  @ApiOperation({ summary: 'Customer list with order count + money spent' })
  list(@Query() query: ListCustomersQueryDto) {
    return this.customers.list(query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Customer detail: profile, addresses, recent orders' })
  getOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.customers.getOne(id);
  }
}
