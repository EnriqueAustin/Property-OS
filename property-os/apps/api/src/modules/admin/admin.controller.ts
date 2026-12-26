import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AdminService } from './admin.service';
import { PlatformAdminGuard } from './guards/platform-admin.guard';
import { TenantsQueryDto } from './dto/tenants-query.dto';
import { ReasonDto } from './dto/reason.dto';

@Controller('admin')
@UseGuards(PlatformAdminGuard)
export class AdminController {
  constructor(private readonly admin: AdminService) {}

  private actor(req: any) {
    return {
      adminUserId: req.user?.userId ?? req.user?.sub,
      ip: req.ip,
      userAgent: req.headers?.['user-agent'],
    };
  }

  @Get('metrics')
  metrics() {
    return this.admin.metrics();
  }

  @Get('tenants')
  listTenants(@Query() query: TenantsQueryDto) {
    return this.admin.listTenants(query);
  }

  @Get('tenants/:userId')
  getTenant(@Param('userId', new ParseUUIDPipe()) userId: string) {
    return this.admin.getTenant(userId);
  }

  @Post('tenants/:userId/suspend')
  suspend(
    @Param('userId', new ParseUUIDPipe()) userId: string,
    @Body() dto: ReasonDto,
    @Req() req: any,
  ) {
    return this.admin.suspendTenant(userId, dto.reason, this.actor(req));
  }

  @Post('tenants/:userId/unsuspend')
  unsuspend(
    @Param('userId', new ParseUUIDPipe()) userId: string,
    @Body() dto: ReasonDto,
    @Req() req: any,
  ) {
    return this.admin.unsuspendTenant(userId, dto.reason, this.actor(req));
  }

  @Post('impersonate/:userId')
  impersonate(
    @Param('userId', new ParseUUIDPipe()) userId: string,
    @Body() dto: ReasonDto,
    @Req() req: any,
  ) {
    return this.admin.impersonate(userId, dto.reason, this.actor(req));
  }
}
