import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Resend } from 'resend';
import { EMAIL_ENQUEUER } from '../../queue/email-enqueuer';
import type { EmailEnqueuer } from '../../queue/email-enqueuer';
import { maskEmail } from './mask-email';

export { maskEmail };

export interface EmailPayload {
  to: string;
  subject: string;
  html: string;
  from?: string;
  /** The notifications row to update once the queued email is really sent or has failed for good. */
  notificationId?: string;
}

/** `queued` means accepted for sending, not sent: the outcome arrives later on the notification. */
export type EmailResult = { success: boolean; queued?: boolean; providerRef?: string; error?: string };

@Injectable()
export class EmailProvider {
  private readonly logger = new Logger(EmailProvider.name);
  private resend: Resend | null = null;

  constructor(
    private config: ConfigService,
    @Optional() @Inject(EMAIL_ENQUEUER) private readonly emailQueue?: EmailEnqueuer,
  ) {
    const apiKey = this.config.get<string>('RESEND_API_KEY');
    if (apiKey) {
      this.resend = new Resend(apiKey);
    }
  }

  isConfigured(): boolean {
    return !!this.resend;
  }

  /**
   * Public API (unchanged for callers): hand the email to the queue so it is
   * sent by a worker with retries/backoff. Falls back to sending synchronously
   * when the queue is disabled or unavailable (dev / tests).
   */
  async send(payload: EmailPayload): Promise<EmailResult> {
    if (this.resend && this.emailQueue?.enabled) {
      const queued = await this.emailQueue.enqueue(payload);
      if (queued) {
        this.logger.log(`Email to ${maskEmail(payload.to)} queued`);
        return { success: true, queued: true };
      }
    }
    return this.sendNow(payload);
  }

  /**
   * Perform the actual Resend send. Used by the email queue processor and as
   * the synchronous fallback / test entry point.
   */
  async sendNow(payload: EmailPayload): Promise<EmailResult> {
    if (!this.resend) {
      this.logger.warn(
        `[STUB] Email not sent (no RESEND_API_KEY configured). To: ${maskEmail(payload.to)}, Subject: ${payload.subject}`,
      );
      return { success: false, error: 'No email provider configured (RESEND_API_KEY missing)' };
    }

    const from = payload.from || this.config.get<string>('EMAIL_FROM') || 'PropertyOS <noreply@propertyos.co.za>';

    try {
      const { data, error } = await this.resend.emails.send({
        from,
        to: payload.to,
        subject: payload.subject,
        html: payload.html,
      });

      if (error) {
        this.logger.error(`Resend error: ${error.message}`);
        return { success: false, error: error.message };
      }

      this.logger.log(`Email sent to ${maskEmail(payload.to)}, id: ${data?.id}`);
      return { success: true, providerRef: data?.id };
    } catch (err: any) {
      this.logger.error(`Resend exception: ${err.message}`);
      return { success: false, error: err.message };
    }
  }
}
