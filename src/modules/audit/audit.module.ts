import { Global, Module } from '@nestjs/common';
import { AuditService } from './audit.service.js';
import { AuditQueryService } from './audit-query.service.js';
import { AdminAuditLogsController } from './admin-audit-logs.controller.js';

@Global()
@Module({
  providers: [AuditService, AuditQueryService],
  exports: [AuditService],
  controllers: [AdminAuditLogsController],
})
export class AuditModule {}
