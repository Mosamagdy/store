import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { ADMIN_PANEL_ROLES } from '../../common/constants/admin-roles.js';
import { AuditQueryService } from './audit-query.service.js';
import { ListAuditLogsQueryDto } from './dto/list-audit-logs-query.dto.js';

@ApiTags('audit')
@ApiBearerAuth()
@Controller('admin/audit-logs')
@Roles(...ADMIN_PANEL_ROLES)
export class AdminAuditLogsController {
  constructor(private readonly audit: AuditQueryService) {}

  @Get()
  @ApiOperation({
    summary: 'Recent admin/system changes (field names only, never row snapshots)',
  })
  list(@Query() query: ListAuditLogsQueryDto) {
    return this.audit.list(query);
  }
}
