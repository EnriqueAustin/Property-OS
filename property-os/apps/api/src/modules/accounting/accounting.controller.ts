import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AccountingService } from './accounting.service';
import { PropertyGuard } from '../../common/guards/property.guard';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { Permission } from '../../common/permissions/permissions.enum';
import {
  ConnectAccountingDto,
  OAuthCallbackDto,
  UpdateConnectionSettingsDto,
} from './dto/connect-accounting.dto';

@Controller('properties/:propertyId/accounting')
@UseGuards(PropertyGuard)
export class AccountingController {
  constructor(
    private readonly accountingService: AccountingService,
    private readonly config: ConfigService,
  ) {}

  private userId(req: any): string | undefined {
    return req.user?.userId ?? req.user?.sub;
  }

  /**
   * The provider sends the browser back to this web page (C5). The page reads
   * code/state, calls the callback endpoint below with the session cookie and
   * then routes to /dashboard/accounting with a status message. Must match the
   * redirect URI registered with each provider.
   */
  private oauthRedirectUri(): string {
    const frontendUrl = this.config.get<string>('FRONTEND_URL', 'http://localhost:3000');
    return `${frontendUrl.replace(/\/+$/, '')}/dashboard/accounting/callback`;
  }

  @Post('connections')
  @RequirePermission(Permission.ACCOUNTING_MANAGE)
  async connect(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Body() dto: ConnectAccountingDto,
    @Req() req: any,
  ) {
    return this.accountingService.initiateConnection(
      propertyId,
      dto.providerType,
      this.oauthRedirectUri(),
      this.userId(req),
    );
  }

  @Get('connections')
  @RequirePermission(Permission.ACCOUNTING_VIEW)
  async listConnections(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
  ) {
    return this.accountingService.listConnections(propertyId);
  }

  @Get('connections/:connectionId')
  @RequirePermission(Permission.ACCOUNTING_VIEW)
  async getConnection(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Param('connectionId', new ParseUUIDPipe()) connectionId: string,
  ) {
    return this.accountingService.getConnectionDetail(connectionId, propertyId);
  }

  @Get('connections/:connectionId/callback')
  @RequirePermission(Permission.ACCOUNTING_MANAGE)
  async oauthCallback(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Param('connectionId', new ParseUUIDPipe()) connectionId: string,
    @Query() query: OAuthCallbackDto,
    @Req() req: any,
  ) {
    // Called by the web callback page (apps/web/app/dashboard/accounting/callback)
    // via fetch; it returns JSON and the page does the final navigation.
    const conn = await this.accountingService.handleOAuthCallback(
      connectionId,
      query.code,
      this.oauthRedirectUri(),
      propertyId,
      query.state,
      this.userId(req),
    );
    return {
      connected: true,
      connectionId: conn.id,
      providerType: conn.provider_type,
      organisationName: conn.organisation_name ?? null,
    };
  }

  @Patch('connections/:connectionId/settings')
  @RequirePermission(Permission.ACCOUNTING_MANAGE)
  async updateSettings(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Param('connectionId', new ParseUUIDPipe()) connectionId: string,
    @Body() dto: UpdateConnectionSettingsDto,
  ) {
    return this.accountingService.updateSettings(connectionId, dto, propertyId);
  }

  @Delete('connections/:connectionId')
  @RequirePermission(Permission.ACCOUNTING_MANAGE)
  async disconnect(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Param('connectionId', new ParseUUIDPipe()) connectionId: string,
  ) {
    await this.accountingService.disconnect(connectionId, propertyId);
    return { message: 'Disconnected' };
  }

  @Get('connections/:connectionId/accounts')
  @RequirePermission(Permission.ACCOUNTING_VIEW)
  async getAccounts(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Param('connectionId', new ParseUUIDPipe()) connectionId: string,
  ) {
    return this.accountingService.getAccounts(connectionId, propertyId);
  }

  @Post('connections/:connectionId/sync')
  @RequirePermission(Permission.ACCOUNTING_MANAGE)
  async manualSync(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Param('connectionId', new ParseUUIDPipe()) connectionId: string,
  ) {
    // B21: actually push unsynced invoices/payments for this connection.
    const result = await this.accountingService.manualSync(connectionId, propertyId);
    return { message: 'Manual sync complete', ...result };
  }

  @Post('connections/:connectionId/sync/invoice/:invoiceId')
  @RequirePermission(Permission.ACCOUNTING_MANAGE)
  async syncInvoice(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Param('connectionId', new ParseUUIDPipe()) connectionId: string,
    @Param('invoiceId', new ParseUUIDPipe()) invoiceId: string,
  ) {
    return this.accountingService.syncInvoice(connectionId, invoiceId, propertyId);
  }

  @Post('connections/:connectionId/sync/payment/:paymentId')
  @RequirePermission(Permission.ACCOUNTING_MANAGE)
  async syncPayment(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Param('connectionId', new ParseUUIDPipe()) connectionId: string,
    @Param('paymentId', new ParseUUIDPipe()) paymentId: string,
  ) {
    return this.accountingService.syncPayment(connectionId, paymentId, propertyId);
  }

  @Get('sync-logs')
  @RequirePermission(Permission.ACCOUNTING_VIEW)
  async getSyncLogs(
    @Param('propertyId', new ParseUUIDPipe()) propertyId: string,
    @Query('limit') limit?: string,
  ) {
    return this.accountingService.getSyncLogsByProperty(
      propertyId,
      limit ? parseInt(limit, 10) : 50,
    );
  }
}
