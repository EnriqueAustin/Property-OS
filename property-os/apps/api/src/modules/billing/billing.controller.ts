import {
  Body,
  Controller,
  Get,
  Post,
  Req,
  Request,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { BillingService } from './billing.service';
import { CheckoutDto } from './dto/checkout.dto';
import { Public } from '../../common/decorators/public.decorator';

@Controller('billing')
export class BillingController {
  constructor(private readonly billing: BillingService) {}

  @Public()
  @Get('plans')
  getPlans() {
    return this.billing.getPlans();
  }

  @Get('subscription')
  getSubscription(@Request() req) {
    const userId = req.user?.userId ?? req.user?.sub;
    return this.billing.getSubscriptionView(userId);
  }

  @Post('checkout')
  checkout(@Request() req, @Body() dto: CheckoutDto) {
    const userId = req.user?.userId ?? req.user?.sub;
    return this.billing.checkout(userId, dto.planCode);
  }

  @Post('cancel')
  cancel(@Request() req) {
    const userId = req.user?.userId ?? req.user?.sub;
    return this.billing.cancel(userId);
  }

  // -- PayFast subscription ITN (public, token-hardened in the service) --------

  @Public()
  @Throttle({ default: { ttl: 60000, limit: 200 } })
  @Post('payfast/itn')
  async handleItn(@Body() body: Record<string, string>, @Req() req: any) {
    const ip = req.ip || req.connection?.remoteAddress || '';
    await this.billing.handleItn(body, ip);
    return 'OK';
  }
}
