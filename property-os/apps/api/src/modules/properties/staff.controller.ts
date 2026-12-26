import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Body,
  Request,
  UseGuards,
  ParseUUIDPipe,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { PropertyGuard } from '../../common/guards/property.guard';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { Permission } from '../../common/permissions/permissions.enum';
import { PlanLimit } from '../billing/decorators/plan-limit.decorator';
import { StaffService } from './staff.service';
import { InviteStaffDto, UpdateStaffRoleDto, UpdateStaffPermissionsDto } from './dto/staff.dto';

@Controller('properties/:propertyId/staff')
@UseGuards(PropertyGuard)
export class StaffController {
  constructor(private staffService: StaffService) {}

  @Get()
  @RequirePermission(Permission.STAFF_VIEW)
  list(@Request() req, @Param('propertyId', ParseUUIDPipe) propertyId: string) {
    return this.staffService.listStaff(propertyId, req.propertyUser);
  }

  @Get('permissions-schema')
  @RequirePermission(Permission.STAFF_VIEW)
  permissionsSchema() {
    return this.staffService.getPermissionSchema();
  }

  @Post()
  @RequirePermission(Permission.STAFF_MANAGE)
  @PlanLimit('staff')
  invite(
    @Request() req,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Body() dto: InviteStaffDto,
  ) {
    return this.staffService.inviteStaff(propertyId, dto, req.propertyUser);
  }

  @Post(':membershipId/resend-invite')
  @RequirePermission(Permission.STAFF_MANAGE)
  @Throttle({ default: { ttl: 60000, limit: 5 } })
  resendInvite(
    @Request() req,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Param('membershipId', ParseUUIDPipe) membershipId: string,
  ) {
    return this.staffService.resendInvite(propertyId, membershipId, req.propertyUser);
  }

  @Patch(':membershipId/role')
  @RequirePermission(Permission.STAFF_MANAGE)
  updateRole(
    @Request() req,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Param('membershipId', ParseUUIDPipe) membershipId: string,
    @Body() dto: UpdateStaffRoleDto,
  ) {
    return this.staffService.updateRole(propertyId, membershipId, dto, req.propertyUser);
  }

  @Patch(':membershipId/permissions')
  @RequirePermission(Permission.STAFF_MANAGE)
  updatePermissions(
    @Request() req,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Param('membershipId', ParseUUIDPipe) membershipId: string,
    @Body() dto: UpdateStaffPermissionsDto,
  ) {
    return this.staffService.updatePermissions(
      propertyId,
      membershipId,
      dto,
      req.propertyUser,
    );
  }

  @Patch(':membershipId/toggle-active')
  @RequirePermission(Permission.STAFF_MANAGE)
  toggleActive(
    @Request() req,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Param('membershipId', ParseUUIDPipe) membershipId: string,
  ) {
    return this.staffService.toggleActive(propertyId, membershipId, req.propertyUser);
  }

  @Delete(':membershipId')
  @RequirePermission(Permission.STAFF_MANAGE)
  remove(
    @Request() req,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Param('membershipId', ParseUUIDPipe) membershipId: string,
  ) {
    return this.staffService.removeStaff(propertyId, membershipId, req.propertyUser);
  }
}
