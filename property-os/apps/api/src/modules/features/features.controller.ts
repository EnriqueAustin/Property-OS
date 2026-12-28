import { Controller, Get } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Public } from '../../common/decorators/public.decorator';

const ACCOUNTING_KEYS = { xero: 'XERO', sage: 'SAGE', quickbooks: 'QBO', zoho: 'ZOHO', freshbooks: 'FRESHBOOKS' };

/** Which outside services this installation is connected to, so the web app offers only what works. */
@Controller('features')
export class FeaturesController {
  constructor(private readonly config: ConfigService) {}

  @Public()
  @Get()
  list() {
    const has = (...keys: string[]) => keys.every((key) => !!this.config.get<string>(key)?.trim());
    return {
      google: has('GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'),
      email: has('RESEND_API_KEY'),
      whatsapp: has('WHATSAPP_ACCESS_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID'),
      channex: has('CHANNEX_API_KEY'),
      billing: has('BILLING_PAYFAST_MERCHANT_ID', 'BILLING_PAYFAST_MERCHANT_KEY'),
      accounting: Object.entries(ACCOUNTING_KEYS)
        .filter(([, prefix]) => has(`${prefix}_CLIENT_ID`, `${prefix}_CLIENT_SECRET`))
        .map(([provider]) => provider),
    };
  }
}
