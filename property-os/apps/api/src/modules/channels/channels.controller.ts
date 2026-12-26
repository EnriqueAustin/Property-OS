import {
  Body,
  Controller,
  Delete,
  Get,
  BadGatewayException,
  Res,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { ChannelsService } from './channels.service';
import { PropertyGuard } from '../../common/guards/property.guard';
import { Public } from '../../common/decorators/public.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { Permission } from '../../common/permissions/permissions.enum';
import { PlanLimit } from '../billing/decorators/plan-limit.decorator';
import { CreateChannelDto } from './dto/create-channel.dto';
import { UpdateChannelDto } from './dto/update-channel.dto';
import {
  CreateChannelMappingDto,
  UpdateChannelMappingDto,
} from './dto/channel-mapping.dto';

@Controller()
export class ChannelsController {
  constructor(private readonly channels: ChannelsService) {}

  // --- Admin endpoints (auth + property guard) ------------------------------

  @Post('properties/:propertyId/channels')
  @UseGuards(PropertyGuard)
  @RequirePermission(Permission.CHANNELS_MANAGE)
  @PlanLimit('channels')
  create(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Body() dto: CreateChannelDto,
  ) {
    // propertyId comes from the route, never the body (UAT T05-F1).
    return this.channels.createChannel({ ...dto, propertyId }).then((c) => this.channels.toPublic(c));
  }

  @Get('properties/:propertyId/channels')
  @UseGuards(PropertyGuard)
  @RequirePermission(Permission.CHANNELS_VIEW)
  list(@Param('propertyId', new ParseUUIDPipe()) propertyId: string) {
    return this.channels
      .listChannels(propertyId)
      .then((list) => list.map((c) => this.channels.toPublic(c)));
  }

  @Get('properties/:propertyId/channels/:channelId')
  @UseGuards(PropertyGuard)
  @RequirePermission(Permission.CHANNELS_VIEW)
  getOne(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Param('channelId', new ParseUUIDPipe()) channelId: string,
  ) {
    return this.channels.getChannel(channelId, propertyId).then((c) => this.channels.toPublic(c));
  }

  /** Full iCal export token, for building the OTA export URLs (N9). */
  @Get('properties/:propertyId/channels/:channelId/ical-export-token')
  @UseGuards(PropertyGuard)
  @RequirePermission(Permission.CHANNELS_MANAGE)
  icalExportToken(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Param('channelId', new ParseUUIDPipe()) channelId: string,
  ) {
    return this.channels.getIcalExportToken(channelId, propertyId);
  }

  @Patch('properties/:propertyId/channels/:channelId')
  @UseGuards(PropertyGuard)
  @RequirePermission(Permission.CHANNELS_MANAGE)
  update(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Param('channelId', new ParseUUIDPipe()) channelId: string,
    @Body() dto: UpdateChannelDto,
  ) {
    return this.channels
      .updateChannel(channelId, propertyId, dto)
      .then((c) => this.channels.toPublic(c));
  }

  @Delete('properties/:propertyId/channels/:channelId')
  @UseGuards(PropertyGuard)
  @RequirePermission(Permission.CHANNELS_MANAGE)
  remove(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Param('channelId', new ParseUUIDPipe()) channelId: string,
  ) {
    return this.channels.deleteChannel(channelId, propertyId);
  }

  // --- Mapping endpoints ----------------------------------------------------

  @Post('properties/:propertyId/channels/:channelId/mappings')
  @UseGuards(PropertyGuard)
  @RequirePermission(Permission.CHANNELS_MANAGE)
  addMapping(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Param('channelId', new ParseUUIDPipe()) channelId: string,
    @Body() dto: CreateChannelMappingDto,
  ) {
    return this.channels.addMapping(channelId, propertyId, dto);
  }

  @Patch('properties/:propertyId/channels/:channelId/mappings/:mappingId')
  @UseGuards(PropertyGuard)
  @RequirePermission(Permission.CHANNELS_MANAGE)
  updateMapping(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Param('channelId', new ParseUUIDPipe()) channelId: string,
    @Param('mappingId', new ParseUUIDPipe()) mappingId: string,
    @Body() dto: UpdateChannelMappingDto,
  ) {
    return this.channels.updateMapping(mappingId, channelId, propertyId, dto);
  }

  @Delete('properties/:propertyId/channels/:channelId/mappings/:mappingId')
  @UseGuards(PropertyGuard)
  @RequirePermission(Permission.CHANNELS_MANAGE)
  removeMapping(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Param('channelId', new ParseUUIDPipe()) channelId: string,
    @Param('mappingId', new ParseUUIDPipe()) mappingId: string,
  ) {
    return this.channels.removeMapping(mappingId, channelId, propertyId);
  }

  // --- Sync endpoints -------------------------------------------------------

  @Post('properties/:propertyId/channels/:channelId/sync')
  @UseGuards(PropertyGuard)
  @RequirePermission(Permission.CHANNELS_MANAGE)
  async triggerSync(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Param('channelId', new ParseUUIDPipe()) channelId: string,
  ) {
    const log = await this.channels.syncICalImport(channelId, propertyId);
    if (log.status === 'failed') {
      throw new BadGatewayException(
        `Sync failed: ${log.error_message ?? 'unknown error'}`,
      );
    }
    return log;
  }

  @Get('properties/:propertyId/channels/:channelId/test')
  @UseGuards(PropertyGuard)
  @RequirePermission(Permission.CHANNELS_VIEW)
  testConnection(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Param('channelId', new ParseUUIDPipe()) channelId: string,
  ) {
    return this.channels.testConnection(channelId, propertyId);
  }

  @Get('properties/:propertyId/channels/:channelId/logs')
  @UseGuards(PropertyGuard)
  @RequirePermission(Permission.CHANNELS_VIEW)
  getSyncLogs(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Param('channelId', new ParseUUIDPipe()) channelId: string,
    @Query('limit') limit?: string,
  ) {
    return this.channels.getSyncLogs(
      channelId,
      propertyId,
      limit ? parseInt(limit) : 20,
    );
  }

  // --- Revenue by channel report -------------------------------------------

  @Get('properties/:propertyId/channels/reports/revenue')
  @UseGuards(PropertyGuard)
  @RequirePermission(Permission.REPORTS_VIEW)
  revenueByChannel(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    return this.channels.getRevenueByChannel(
      propertyId,
      from ?? startDate,
      to ?? endDate,
    );
  }

  // --- Rate parity -----------------------------------------------------------

  @Get('properties/:propertyId/channels/reports/rate-parity')
  @UseGuards(PropertyGuard)
  @RequirePermission(Permission.CHANNELS_VIEW)
  rateParity(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
  ) {
    return this.channels.getRateParity(propertyId);
  }

  // --- Public iCal export (no auth, token-based) ----------------------------

  @Public()
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  @Get('public/ical/:token/:roomTypeId')
  async icalExport(
    @Param('token') token: string,
    @Param('roomTypeId', new ParseUUIDPipe()) roomTypeId: string,
    @Res() res: Response,
  ) {
    const body = await this.channels.getICalExportByToken(token, roomTypeId);
    // @Res() bypasses the global ResponseInterceptor envelope: OTAs need the raw
    // text/calendar body.
    res
      .status(200)
      .set({
        'Content-Type': 'text/calendar; charset=utf-8',
        'Content-Disposition': 'inline; filename="calendar.ics"',
        'Cache-Control': 'no-store',
      })
      .send(body);
  }
}
