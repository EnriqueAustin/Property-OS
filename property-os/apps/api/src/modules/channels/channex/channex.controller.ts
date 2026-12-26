import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Throttle } from '@nestjs/throttler';
import { timingSafeEqual } from 'crypto';
import { ChannexService } from './channex.service';
import { PropertyGuard } from '../../../common/guards/property.guard';
import { Public } from '../../../common/decorators/public.decorator';
import { RequirePermission } from '../../../common/decorators/require-permission.decorator';
import { Permission } from '../../../common/permissions/permissions.enum';

/** Routes for the Channex channel-manager integration. Kept out of
 * channels.controller.ts so plan-limit decorators there are untouched. */
@Controller()
export class ChannexController {
  constructor(
    private readonly channex: ChannexService,
    private readonly config: ConfigService,
  ) {}

  // --- Provisioning / setup -------------------------------------------------

  @Post('properties/:propertyId/channels/:channelId/channex/provision-property')
  @UseGuards(PropertyGuard)
  @RequirePermission(Permission.CHANNELS_MANAGE)
  provisionProperty(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Param('channelId', new ParseUUIDPipe()) channelId: string,
    @Body() body: { channexPropertyId?: string },
  ) {
    return this.channex.provisionProperty(channelId, propertyId, body?.channexPropertyId);
  }

  @Post('properties/:propertyId/channels/:channelId/channex/provision-mappings')
  @UseGuards(PropertyGuard)
  @RequirePermission(Permission.CHANNELS_MANAGE)
  provisionMappings(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Param('channelId', new ParseUUIDPipe()) channelId: string,
  ) {
    return this.channex.provisionMappings(channelId, propertyId);
  }

  // --- On-demand sync -------------------------------------------------------

  @Post('properties/:propertyId/channels/:channelId/channex/full-sync')
  @UseGuards(PropertyGuard)
  @RequirePermission(Permission.CHANNELS_MANAGE)
  fullSync(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Param('channelId', new ParseUUIDPipe()) channelId: string,
  ) {
    return this.channex.fullSync(channelId, propertyId);
  }

  @Post('properties/:propertyId/channels/:channelId/channex/poll')
  @UseGuards(PropertyGuard)
  @RequirePermission(Permission.CHANNELS_MANAGE)
  poll(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Param('channelId', new ParseUUIDPipe()) channelId: string,
  ) {
    return this.channex.pollRevisions(channelId, propertyId);
  }

  @Get('properties/:propertyId/channels/:channelId/channex/logs')
  @UseGuards(PropertyGuard)
  @RequirePermission(Permission.CHANNELS_VIEW)
  logs(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Param('channelId', new ParseUUIDPipe()) channelId: string,
    @Query('limit') limit?: string,
  ) {
    return this.channex.getSyncLogs(channelId, propertyId, limit ? parseInt(limit, 10) : 20);
  }

  // --- Public webhook (shared-secret protected, no JWT) ---------------------

  @Public()
  @Throttle({ default: { ttl: 60000, limit: 120 } })
  @Post('channels/channex/webhook')
  async webhook(
    @Headers('x-channex-secret') headerSecret: string | undefined,
    @Query('propertyId') propertyId: string | undefined,
    @Body() body: { property_id?: string },
  ) {
    const expected = this.config.get<string>('CHANNEX_WEBHOOK_SECRET', '');
    if (!expected) {
      // Refuse rather than accept unauthenticated callbacks.
      throw new ForbiddenException('Channex webhook secret is not configured');
    }
    const provided = headerSecret || '';
    if (!this.secretsMatch(provided, expected)) {
      throw new UnauthorizedException('Invalid Channex webhook secret');
    }
    const prop = body?.property_id || propertyId;
    const result = await this.channex.handleWebhook(prop);
    return { ok: true, ...result };
  }

  private secretsMatch(a: string, b: string): boolean {
    if (!a || !b) return false;
    const bufA = Buffer.from(a);
    const bufB = Buffer.from(b);
    if (bufA.length !== bufB.length) return false;
    try {
      return timingSafeEqual(bufA, bufB);
    } catch {
      return false;
    }
  }
}
