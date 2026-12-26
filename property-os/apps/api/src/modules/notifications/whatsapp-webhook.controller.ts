import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Logger,
  Post,
  Query,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import { SkipThrottle, Throttle } from '@nestjs/throttler';
import { Public } from '../../common/decorators/public.decorator';
import { WhatsappProvider } from './providers/whatsapp.provider';
import { NotificationsService } from './notifications.service';

/**
 * Meta WhatsApp Cloud API webhooks.
 *   GET  /webhooks/whatsapp  -> verification handshake (hub.challenge)
 *   POST /webhooks/whatsapp  -> delivery statuses (signed with the app secret)
 *
 * NOTE: strict X-Hub-Signature-256 verification needs the *raw* request body.
 * The app should be bootstrapped with `NestFactory.create(AppModule, { rawBody: true })`
 * so `req.rawBody` is populated; otherwise we fall back to re-serialising the
 * parsed body, which only matches for canonical JSON.
 */
@Controller('webhooks/whatsapp')
export class WhatsappWebhookController {
  private readonly logger = new Logger(WhatsappWebhookController.name);

  constructor(
    private readonly whatsapp: WhatsappProvider,
    private readonly notifications: NotificationsService,
  ) {}

  // -- Verification handshake -------------------------------------------------

  @Public()
  @SkipThrottle()
  @Get()
  verify(
    @Query('hub.mode') mode: string,
    @Query('hub.verify_token') token: string,
    @Query('hub.challenge') challenge: string,
  ) {
    const expected = this.whatsapp.getVerifyToken();
    if (mode === 'subscribe' && expected && token === expected) {
      // Meta expects the raw challenge echoed back.
      return challenge;
    }
    this.logger.warn('WhatsApp webhook verification failed (bad mode/token)');
    throw new ForbiddenException('Verification failed');
  }

  // -- Delivery status callbacks ----------------------------------------------

  @Public()
  @Throttle({ default: { ttl: 60000, limit: 300 } })
  @Post()
  async receive(@Body() body: any, @Req() req: any) {
    const signature =
      req.headers?.['x-hub-signature-256'] || req.headers?.['X-Hub-Signature-256'];

    const raw: Buffer | string =
      req.rawBody ?? Buffer.from(JSON.stringify(body ?? {}), 'utf8');

    if (!this.whatsapp.verifyWebhookSignature(raw, signature)) {
      this.logger.warn('WhatsApp webhook rejected: invalid X-Hub-Signature-256');
      // Reject unsigned / badly-signed payloads outright (UAT T08-F14) and
      // never act on them.
      throw new UnauthorizedException('Invalid webhook signature');
    }

    const statuses = extractStatuses(body);
    if (statuses.length) {
      await this.notifications.applyWhatsappStatuses(statuses);
    }
    return 'OK';
  }
}

export interface WhatsappStatusUpdate {
  id: string;
  status: string;
  errorMessage?: string;
}

/** Pull delivery statuses out of a Meta webhook payload. */
export function extractStatuses(body: any): WhatsappStatusUpdate[] {
  const out: WhatsappStatusUpdate[] = [];
  const entries = body?.entry ?? [];
  for (const entry of entries) {
    for (const change of entry?.changes ?? []) {
      for (const status of change?.value?.statuses ?? []) {
        if (!status?.id || !status?.status) continue;
        out.push({
          id: status.id,
          status: status.status,
          errorMessage: status?.errors?.[0]?.title || status?.errors?.[0]?.message,
        });
      }
    }
  }
  return out;
}
