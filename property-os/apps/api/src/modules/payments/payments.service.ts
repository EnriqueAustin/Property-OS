import {
  BadRequestException,
  Injectable,
  Logger,
  Optional,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { DataSource, Repository } from 'typeorm';
import { Payment, PaymentProvider, PaymentStatus, PaymentType } from './entities/payment.entity';
import { PaymentSettings } from './entities/payment-settings.entity';
import { Booking, BookingSource, BookingStatus } from '../bookings/entities/booking.entity';
import {
  holdExpiryOf,
  isAutoCancelled,
  reinstateAutoCancelled,
  reinstatedEvent,
} from '../bookings/booking-holds';
import { BOOKING_EVENTS } from '../bookings/events/booking.events';
import { DEFAULT_TIMEZONE } from '../../common/dates';
import { Property } from '../properties/entities/property.entity';
import {
  ConfirmEftPaymentDto,
  InitiateEftPaymentDto,
  InitiatePayfastPaymentDto,
  RecordManualPaymentDto,
} from './dto/create-payment.dto';
import { UpdatePaymentSettingsDto } from './dto/payment-settings.dto';
import {
  buildPayfastRedirectUrl,
  verifyPayfastSignature,
  isValidPayfastHost,
  validatePayfastItn,
} from './utils/payfast.util';
import { PAYMENT_EVENTS, PaymentCompletedEvent, PaymentFailedEvent } from './events/payment.events';
import { computeLedger, computeLedgers, ledgerToMoney } from './utils/ledger';
import { fromCents, toCents } from './utils/money';
import { apiPublicBaseUrl } from './utils/urls';
import { EmailProvider } from '../notifications/providers/email.provider';
import { escapeHtml, safeUrl } from '../notifications/templates/html-escape.util';

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    @InjectRepository(Payment)
    private paymentsRepo: Repository<Payment>,
    @InjectRepository(PaymentSettings)
    private settingsRepo: Repository<PaymentSettings>,
    @InjectRepository(Booking)
    private bookingsRepo: Repository<Booking>,
    @InjectRepository(Property)
    private propertiesRepo: Repository<Property>,
    private config: ConfigService,
    private eventEmitter: EventEmitter2,
    private dataSource: DataSource,
    @Optional() private readonly emailProvider?: EmailProvider,
  ) {}

  // -- PayFast: initiate redirect ---------------------------------------------

  async initiatePayfast(propertyId: string, dto: InitiatePayfastPaymentDto) {
    // The public pay page sends paymentType 'snapscan' (C11): route it to SnapScan, which
    // returns a clean 400 when SnapScan isn't enabled, and charge the balance.
    if ((dto.paymentType as string) === 'snapscan') {
      return this.initiateSnapscan(propertyId, { ...dto, paymentType: PaymentType.BALANCE });
    }
    const booking = await this.getBookingForProperty(dto.bookingId, propertyId);
    const settings = await this.getSettings(propertyId);

    if (!settings.payfast_enabled) {
      throw new BadRequestException('PayFast is not enabled for this property');
    }

    const amount = dto.amount ?? (await this.calcAmount(propertyId, booking, dto.paymentType));

    const payment = this.paymentsRepo.create({
      booking_id: booking.id,
      property_id: propertyId,
      amount,
      currency: booking.currency,
      payment_type: dto.paymentType,
      status: PaymentStatus.PENDING,
      provider: PaymentProvider.PAYFAST,
    });
    const saved = await this.paymentsRepo.save(payment);

    const { url, signature } = buildPayfastRedirectUrl(
      {
        merchant_id: settings.payfast_merchant_id!,
        merchant_key: settings.payfast_merchant_key!,
        ...this.payfastUrls(booking.reference_number),
        name_first: booking.guest?.first_name || 'Guest',
        name_last: booking.guest?.last_name || '',
        email_address: booking.guest?.email || '',
        m_payment_id: saved.id,
        amount: amount.toFixed(2),
        item_name: `Booking ${booking.reference_number}`,
        item_description: `${dto.paymentType} for ${booking.nights} night(s)`,
      },
      settings.payfast_passphrase,
      settings.payfast_sandbox,
    );

    saved.provider_data = { signature };
    await this.paymentsRepo.save(saved);

    return {
      paymentId: saved.id,
      redirectUrl: url,
      amount,
      sandbox: settings.payfast_sandbox,
    };
  }

  // -- SnapScan via PayFast: initiate ------------------------------------------

  async initiateSnapscan(propertyId: string, dto: InitiatePayfastPaymentDto) {
    const booking = await this.getBookingForProperty(dto.bookingId, propertyId);
    const settings = await this.getSettings(propertyId);

    if (!settings.payfast_enabled || !settings.snapscan_enabled) {
      throw new BadRequestException('SnapScan is not enabled for this property');
    }

    const amount = dto.amount ?? (await this.calcAmount(propertyId, booking, dto.paymentType));

    const payment = this.paymentsRepo.create({
      booking_id: booking.id,
      property_id: propertyId,
      amount,
      currency: booking.currency,
      payment_type: dto.paymentType,
      status: PaymentStatus.PENDING,
      provider: PaymentProvider.PAYFAST,
      provider_data: { payment_method: 'snapscan' },
    });
    const saved = await this.paymentsRepo.save(payment);

    const { url, signature } = buildPayfastRedirectUrl(
      {
        merchant_id: settings.payfast_merchant_id!,
        merchant_key: settings.payfast_merchant_key!,
        ...this.payfastUrls(booking.reference_number),
        name_first: booking.guest?.first_name || 'Guest',
        name_last: booking.guest?.last_name || '',
        email_address: booking.guest?.email || '',
        m_payment_id: saved.id,
        amount: amount.toFixed(2),
        item_name: `Booking ${booking.reference_number}`,
        item_description: `${dto.paymentType} for ${booking.nights} night(s)`,
        payment_method: 'sc',
      } as any,
      settings.payfast_passphrase,
      settings.payfast_sandbox,
    );

    saved.provider_data = { ...saved.provider_data, signature };
    await this.paymentsRepo.save(saved);

    return {
      paymentId: saved.id,
      redirectUrl: url,
      amount,
      paymentMethod: 'snapscan',
      sandbox: settings.payfast_sandbox,
    };
  }

  // -- PayFast ITN webhook (Instant Transaction Notification) -----------------

  async handlePayfastItn(body: Record<string, string>, sourceIp: string) {
    this.logger.log(`PayFast ITN received from ${sourceIp}`);

    const paymentId = body.m_payment_id;
    if (!paymentId) {
      this.logger.warn('ITN missing m_payment_id');
      return;
    }

    const payment = await this.paymentsRepo.findOne({
      where: { id: paymentId },
    });
    if (!payment) {
      this.logger.warn(`ITN for unknown payment: ${paymentId}`);
      return;
    }

    const settings = await this.getSettings(payment.property_id);

    // (e) IP allow-list. Only bypass it outside production, or when THIS
    // property is explicitly in PayFast sandbox mode. A global sandbox flag
    // must never open the allow-list in production.
    const nodeEnv = this.config.get<string>('NODE_ENV') || process.env.NODE_ENV;
    const isProduction = nodeEnv === 'production';
    const allowIpSkip = !isProduction || settings.payfast_sandbox === true;
    if (!allowIpSkip && !isValidPayfastHost(sourceIp)) {
      this.logger.warn(`ITN rejected: invalid source IP ${sourceIp}`);
      return;
    }

    // (d) Signature check. A bad signature is rejected and logged only — it must
    // never mutate the real payment (otherwise anyone could grief it to FAILED).
    const signatureValid = verifyPayfastSignature(
      body,
      settings.payfast_passphrase,
    );
    if (!signatureValid) {
      this.logger.warn(
        `ITN signature mismatch for payment ${paymentId} — rejected, payment left unchanged`,
      );
      return;
    }

    // (a) Amount must match the payment exactly (compare in cents to avoid
    // floating-point drift). Reject any mismatch.
    const grossRaw = body.amount_gross;
    if (grossRaw === undefined || grossRaw === null || grossRaw === '') {
      this.logger.warn(`ITN missing amount_gross for payment ${paymentId} — rejected`);
      return;
    }
    const expectedCents = Math.round(Number(payment.amount) * 100);
    const receivedCents = Math.round(Number(grossRaw) * 100);
    if (!Number.isFinite(receivedCents) || receivedCents !== expectedCents) {
      this.logger.warn(
        `ITN amount mismatch for payment ${paymentId}: expected ${expectedCents}c, got ${grossRaw} — rejected`,
      );
      return;
    }

    // (b) Server-to-server validation with PayFast. Only "VALID" is trusted.
    const serverValidated = await validatePayfastItn(body, settings.payfast_sandbox);
    if (!serverValidated) {
      this.logger.warn(
        `ITN server validation failed for payment ${paymentId} — rejected`,
      );
      return;
    }

    // (c) Idempotency. A replayed ITN for an already-completed payment is
    // acknowledged with 200 but not re-processed (no duplicate events).
    if (payment.status === PaymentStatus.COMPLETED) {
      this.logger.log(
        `ITN replay for already-completed payment ${paymentId} — ignored`,
      );
      return;
    }

    const payfastStatus = body.payment_status;
    const mergedProviderData = { ...(payment.provider_data || {}), itn: body };

    if (payfastStatus === 'COMPLETE') {
      // Conditional, atomic transition so two concurrent COMPLETE ITNs can't
      // both win and double-emit. Only the row still not COMPLETED is updated.
      const result = await this.paymentsRepo
        .createQueryBuilder()
        .update(Payment)
        .set({
          status: PaymentStatus.COMPLETED,
          paid_at: new Date(),
          provider_ref: body.pf_payment_id,
          provider_data: mergedProviderData as any,
        })
        .where('id = :id', { id: paymentId })
        .andWhere('status != :completed', { completed: PaymentStatus.COMPLETED })
        .execute();

      if (!result.affected) {
        this.logger.log(
          `ITN race for payment ${paymentId}: already completed concurrently — not re-emitting`,
        );
        return;
      }

      this.logger.log(`Payment ${paymentId} completed via PayFast`);
      this.eventEmitter.emit(
        PAYMENT_EVENTS.COMPLETED,
        new PaymentCompletedEvent(payment.booking_id, Number(payment.amount), 'PayFast'),
      );
      return;
    }

    payment.provider_ref = body.pf_payment_id;
    payment.provider_data = mergedProviderData;

    if (payfastStatus === 'FAILED') {
      payment.status = PaymentStatus.FAILED;
      payment.failed_at = new Date();
      await this.paymentsRepo.save(payment);
      this.eventEmitter.emit(
        PAYMENT_EVENTS.FAILED,
        new PaymentFailedEvent(payment.booking_id, Number(payment.amount), 'PayFast payment failed'),
      );
      return;
    }

    payment.status = PaymentStatus.PROCESSING;
    await this.paymentsRepo.save(payment);
  }

  // -- EFT: initiate ----------------------------------------------------------

  async initiateEft(propertyId: string, dto: InitiateEftPaymentDto) {
    const booking = await this.getBookingForProperty(dto.bookingId, propertyId);
    const settings = await this.getSettings(propertyId);

    if (!settings.eft_enabled) {
      throw new BadRequestException('EFT is not enabled for this property');
    }

    const amount = dto.amount ?? (await this.calcAmount(propertyId, booking, dto.paymentType));

    const payment = this.paymentsRepo.create({
      booking_id: booking.id,
      property_id: propertyId,
      amount,
      currency: booking.currency,
      payment_type: dto.paymentType,
      status: PaymentStatus.PENDING,
      provider: PaymentProvider.EFT,
      eft_reference: booking.reference_number,
    });
    const saved = await this.paymentsRepo.save(payment);
    const holdExpiresAt = await this.holdForEft(booking, settings);

    return {
      paymentId: saved.id,
      amount,
      status: booking.status,
      holdExpiresAt,
      depositAmount: Number(booking.deposit_amount) || 0,
      bankDetails: {
        bankName: settings.eft_bank_name,
        accountHolder: settings.eft_account_holder,
        accountNumber: settings.eft_account_number,
        branchCode: settings.eft_branch_code,
        accountType: settings.eft_account_type,
        reference: booking.reference_number,
      },
    };
  }

  /**
   * Gives an unpaid booking (and its group) time for an EFT to arrive, once only:
   * a hold that is already set is left alone, however often this is called. The
   * hold never runs past the end of the arrival day. Returns the hold in force.
   */
  async holdForEft(booking: Booking, settings: PaymentSettings): Promise<Date | null> {
    if (booking.status !== BookingStatus.PENDING || booking.source !== BookingSource.DIRECT) {
      return holdExpiryOf(booking);
    }
    await this.dataSource.query(
      `UPDATE bookings b
          SET hold_expires_at = LEAST(
                NOW() + make_interval(hours => $2::int),
                (b.check_in + 1)::timestamp AT TIME ZONE COALESCE(
                  (SELECT z.name FROM properties p JOIN pg_timezone_names z ON z.name = p.timezone
                    WHERE p.id = b.property_id), $3)),
              updated_at = NOW()
        WHERE (b.id = $1 OR b.group_id = (SELECT group_id FROM bookings WHERE id = $1))
          AND b.status = 'pending' AND b.source = 'direct' AND b.hold_expires_at IS NULL`,
      [booking.id, settings.eft_hold_hours, DEFAULT_TIMEZONE],
    );
    const fresh = await this.bookingsRepo.findOne({ where: { id: booking.id } });
    return fresh ? holdExpiryOf(fresh) : null;
  }

  // -- EFT: owner confirms receipt --------------------------------------------

  async confirmEft(
    paymentId: string,
    propertyId: string,
    userId: string,
    dto: ConfirmEftPaymentDto,
  ) {
    const payment = await this.paymentsRepo.findOne({
      where: { id: paymentId, property_id: propertyId },
    });
    if (!payment) throw new NotFoundException('Payment not found');
    if (payment.status !== PaymentStatus.PENDING) {
      throw new BadRequestException('Payment is not in pending state');
    }

    payment.status = PaymentStatus.COMPLETED;
    payment.paid_at = new Date();
    payment.eft_confirmed_by = userId;
    if (dto.eftReference) payment.eft_reference = dto.eftReference;
    if (dto.notes) payment.notes = dto.notes;

    const saved = await this.saveReceivedPayment(payment);
    this.eventEmitter.emit(
      PAYMENT_EVENTS.COMPLETED,
      new PaymentCompletedEvent(saved.booking_id, Number(saved.amount), 'EFT'),
    );
    return saved;
  }

  // -- Manual payment (cash, card swipe, etc.) --------------------------------

  async recordManualPayment(propertyId: string, userId: string, dto: RecordManualPaymentDto) {
    const booking = await this.getBookingForProperty(dto.bookingId, propertyId);

    const amountCents = toCents(dto.amount);
    if (!Number.isFinite(Number(dto.amount)) || amountCents <= 0) {
      throw new BadRequestException('Payment amount must be greater than 0');
    }
    if (dto.paymentType === PaymentType.REFUND) {
      throw new BadRequestException('Use the refunds endpoint to refund a payment');
    }
    // Bound the payment by the outstanding balance (room + folio charges - discounts - payments).
    const ledger = await computeLedger(this.dataSource, propertyId, booking);
    if (amountCents > ledger.balanceCents && !dto.allowOverpayment) {
      throw new BadRequestException({
        code: 'PAYMENT_EXCEEDS_BALANCE',
        message: `Payment of ${fromCents(amountCents).toFixed(2)} exceeds the outstanding balance of ${fromCents(Math.max(ledger.balanceCents, 0)).toFixed(2)}. Set allowOverpayment to record it anyway.`,
        balance: fromCents(ledger.balanceCents),
      });
    }

    const payment = this.paymentsRepo.create({
      booking_id: booking.id,
      property_id: propertyId,
      amount: fromCents(amountCents),
      currency: booking.currency,
      payment_type: dto.paymentType,
      status: PaymentStatus.COMPLETED,
      provider: dto.provider,
      paid_at: new Date(),
      eft_confirmed_by: userId,
      notes: dto.notes,
    });

    const saved = await this.saveReceivedPayment(payment);
    this.eventEmitter.emit(
      PAYMENT_EVENTS.COMPLETED,
      new PaymentCompletedEvent(saved.booking_id, Number(saved.amount), dto.provider),
    );
    return saved;
  }

  /**
   * Stores money staff say has arrived. If the booking's hold ran out in the
   * meantime, the room is taken back in the same transaction, or a 409 says it has gone.
   */
  private async saveReceivedPayment(payment: Payment): Promise<Payment> {
    const booking = await this.bookingsRepo.findOne({
      where: { id: payment.booking_id, property_id: payment.property_id },
    });
    if (!isAutoCancelled(booking)) return this.paymentsRepo.save(payment);

    const { saved, reinstated } = await this.dataSource.transaction(async (manager) => ({
      reinstated: await reinstateAutoCancelled(manager, payment.booking_id),
      saved: await manager.save(Payment, payment),
    }));
    for (const id of reinstated) {
      this.eventEmitter.emit(BOOKING_EVENTS.MODIFIED, reinstatedEvent(id, payment.property_id));
    }
    return saved;
  }

  // -- List payments for a booking --------------------------------------------

  async listPaymentsForBooking(bookingId: string, propertyId: string) {
    const owned = await this.bookingsRepo.existsBy({ id: bookingId, property_id: propertyId });
    if (!owned) throw new NotFoundException('Booking not found');
    return this.paymentsRepo.find({
      where: { booking_id: bookingId, property_id: propertyId },
      order: { created_at: 'DESC' },
    });
  }

  // -- List payments for a property -------------------------------------------

  async listPaymentsForProperty(
    propertyId: string,
    query: { status?: string; page?: number; limit?: number },
  ) {
    const page = query.page ?? 1;
    const limit = Math.min(query.limit ?? 20, 100);

    const qb = this.paymentsRepo
      .createQueryBuilder('p')
      .leftJoinAndSelect('p.booking', 'b')
      .where('p.property_id = :propertyId', { propertyId });

    if (query.status) {
      qb.andWhere('p.status = :status', { status: query.status });
    }

    qb.orderBy('p.created_at', 'DESC')
      .skip((page - 1) * limit)
      .take(limit);

    const [data, total] = await qb.getManyAndCount();
    return {
      data,
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  // -- Payment summary for a booking ------------------------------------------

  async getBookingPaymentSummary(bookingId: string, propertyId: string) {
    const booking = await this.getBookingForProperty(bookingId, propertyId);
    const payments = await this.paymentsRepo.find({
      where: { booking_id: bookingId, property_id: propertyId },
    });

    // One ledger: room + folio charges - discounts, minus payments (see utils/ledger.ts).
    const ledger = await computeLedger(this.dataSource, propertyId, booking);
    const { totalOwed, totalPaid, totalRefunded, balance } = ledgerToMoney(ledger);

    return {
      bookingId,
      totalOwed,
      totalPaid,
      totalRefunded,
      balance,
      fullyPaid: ledger.balanceCents <= 0,
      payments,
    };
  }

  // -- Settings ---------------------------------------------------------------

  async getSettings(propertyId: string): Promise<PaymentSettings> {
    let settings = await this.settingsRepo.findOne({
      where: { property_id: propertyId },
    });
    if (!settings) {
      settings = this.settingsRepo.create({ property_id: propertyId });
      settings = await this.settingsRepo.save(settings);
    }
    return settings;
  }

  async getSettingsSafe(propertyId: string) {
    const settings = await this.getSettings(propertyId);
    const mask = (val: string | null) => val ? `****${val.slice(-4)}` : null;
    return {
      ...settings,
      payfast_merchant_key: mask(settings.payfast_merchant_key),
      payfast_passphrase: settings.payfast_passphrase ? '********' : null,
    };
  }

  async updateSettings(propertyId: string, dto: UpdatePaymentSettingsDto) {
    let settings = await this.getSettings(propertyId);

    if (dto.payfastMerchantId !== undefined) settings.payfast_merchant_id = dto.payfastMerchantId;
    if (dto.payfastMerchantKey !== undefined) settings.payfast_merchant_key = dto.payfastMerchantKey;
    if (dto.payfastPassphrase !== undefined) settings.payfast_passphrase = dto.payfastPassphrase;
    if (dto.payfastSandbox !== undefined) settings.payfast_sandbox = dto.payfastSandbox;
    if (dto.payfastEnabled !== undefined) settings.payfast_enabled = dto.payfastEnabled;
    if (dto.snapscanEnabled !== undefined) settings.snapscan_enabled = dto.snapscanEnabled;
    if (dto.eftEnabled !== undefined) settings.eft_enabled = dto.eftEnabled;
    if (dto.eftBankName !== undefined) settings.eft_bank_name = dto.eftBankName;
    if (dto.eftAccountHolder !== undefined) settings.eft_account_holder = dto.eftAccountHolder;
    if (dto.eftAccountNumber !== undefined) settings.eft_account_number = dto.eftAccountNumber;
    if (dto.eftBranchCode !== undefined) settings.eft_branch_code = dto.eftBranchCode;
    if (dto.eftAccountType !== undefined) settings.eft_account_type = dto.eftAccountType;
    if (dto.eftHoldHours !== undefined) settings.eft_hold_hours = dto.eftHoldHours;

    await this.settingsRepo.save(settings);
    // B3: never echo decrypted secrets back to the client.
    return this.getSettingsSafe(propertyId);
  }

  // -- Balance collection (charge remaining before arrival) --------------------

  async getOutstandingBalances(propertyId: string) {
    const bookings = await this.bookingsRepo
      .createQueryBuilder('b')
      .where('b.property_id = :propertyId', { propertyId })
      .andWhere('b.status IN (:...statuses)', {
        statuses: ['confirmed', 'pending', 'checked_in'],
      })
      .getMany();

    const results: Array<{
      bookingId: string;
      referenceNumber: string;
      guestId: string;
      checkIn: string;
      totalPrice: number;
      totalPaid: number;
      totalRefunded: number;
      balance: number;
      currency: string;
      balanceDueDate: string;
      daysUntilCheckIn: number;
    }> = [];
    const ledgers = await computeLedgers(this.dataSource, propertyId, bookings);
    for (const booking of bookings) {
      const l = ledgers[booking.id];
      const { totalPaid, totalRefunded, balance } = ledgerToMoney(l);

      if (l.balanceCents > 0) {
        results.push({
          bookingId: booking.id,
          referenceNumber: booking.reference_number,
          guestId: booking.guest_id,
          checkIn: booking.check_in,
          totalPrice: fromCents(l.totalCents),
          totalPaid,
          totalRefunded,
          balance,
          currency: booking.currency,
          balanceDueDate: booking.balance_due_date,
          daysUntilCheckIn: Math.ceil(
            (new Date(booking.check_in).getTime() - Date.now()) / (1000 * 60 * 60 * 24),
          ),
        });
      }
    }

    return results.sort((a, b) => a.daysUntilCheckIn - b.daysUntilCheckIn);
  }

  async generatePaymentLink(propertyId: string, bookingId: string) {
    const summary = await this.getBookingPaymentSummary(bookingId, propertyId);
    if (summary.fullyPaid) {
      throw new BadRequestException('Booking is already fully paid');
    }

    const booking = await this.getBookingForProperty(bookingId, propertyId);
    const paymentUrl = `${this.frontendBaseUrl()}/pay/${encodeURIComponent(booking.reference_number)}`;

    // C10: email the link to the guest. A send failure never fails the request: the
    // dashboard still gets paymentUrl to copy, and `emailed` says whether it went out.
    let emailed = false;
    const to = booking.guest?.email;
    if (to && this.emailProvider) {
      try {
        const property = await this.propertiesRepo.findOne({ where: { id: propertyId } });
        await this.emailProvider.send({
          to,
          subject: `Payment link for booking ${booking.reference_number}`,
          html: this.paymentLinkEmailHtml(
            booking.guest?.first_name || 'there',
            property?.name || 'your booking',
            booking.reference_number,
            `${booking.currency} ${summary.balance.toFixed(2)}`,
            paymentUrl,
          ),
        });
        emailed = true;
      } catch (err: any) {
        this.logger.error(`Payment link email failed for booking ${bookingId}: ${err?.message ?? err}`);
      }
    }

    return {
      bookingId,
      referenceNumber: booking.reference_number,
      balance: summary.balance,
      currency: booking.currency,
      paymentUrl,
      emailed,
      emailedTo: emailed ? to : null,
    };
  }

  private paymentLinkEmailHtml(
    firstName: string,
    propertyName: string,
    reference: string,
    amount: string,
    link: string,
  ) {
    return `
      <div style="font-family: Arial, sans-serif; max-width: 480px; margin: 0 auto;">
        <h2 style="color:#0f172a;">Balance due</h2>
        <p>Hi ${escapeHtml(firstName)},</p>
        <p>The outstanding balance on your booking <strong>${escapeHtml(reference)}</strong> at
          <strong>${escapeHtml(propertyName)}</strong> is <strong>${escapeHtml(amount)}</strong>.</p>
        <p style="margin:24px 0;">
          <a href="${safeUrl(link)}" style="background:#2563eb;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;display:inline-block;">Pay now</a>
        </p>
        <p style="font-size:12px;color:#64748b;">For your security you'll be asked to confirm your email before paying.</p>
      </div>
    `;
  }

  /** Which online methods the guest pay page should offer (C11). */
  async getPublicPaymentMethods(propertyId: string) {
    const s = await this.getSettings(propertyId);
    return {
      payfast: !!s.payfast_enabled,
      snapscan: !!s.payfast_enabled && !!s.snapscan_enabled,
      eft: !!s.eft_enabled,
    };
  }

  // -- Helpers ----------------------------------------------------------------

  private async getBookingForProperty(bookingId: string, propertyId: string): Promise<Booking> {
    const booking = await this.bookingsRepo.findOne({
      where: { id: bookingId, property_id: propertyId },
      relations: ['guest'],
    });
    if (!booking) throw new NotFoundException('Booking not found');
    return booking;
  }

  /**
   * Amount to charge for an online payment (C4):
   *   deposit -> stored booking deposit (legacy fallback 50% of room total)
   *   balance -> outstanding ledger balance (room + folio - discounts - payments + refunds)
   *   full    -> ledger total (room + folio - discounts)
   * Rejects a zero/negative balance and any other type (e.g. refund) with a 400.
   */
  private async calcAmount(
    propertyId: string,
    booking: Booking,
    paymentType: PaymentType,
  ): Promise<number> {
    if (paymentType === PaymentType.DEPOSIT) {
      // Use the deposit stored at booking time (property deposit_percentage).
      // Fall back to 50% only for legacy bookings created before it was persisted.
      const stored = Number(booking.deposit_amount);
      if (stored > 0) return stored;
      return Math.ceil(Number(booking.total_price) * 0.5 * 100) / 100;
    }
    if (paymentType !== PaymentType.BALANCE && paymentType !== PaymentType.FULL) {
      throw new BadRequestException(`Unsupported payment type: ${paymentType}`);
    }
    const ledger = await computeLedger(this.dataSource, propertyId, booking);
    if (paymentType === PaymentType.FULL) return fromCents(ledger.totalCents);
    if (ledger.balanceCents <= 0) {
      throw new BadRequestException('This booking has no outstanding balance');
    }
    return fromCents(ledger.balanceCents);
  }

  /**
   * PayFast return/cancel/notify URLs (B16/C3). Guests land back on the web pay page
   * (FRONTEND_URL); PayFast posts the ITN to the API's public base (API_URL) under the
   * global /api prefix set in main.ts.
   */
  private payfastUrls(referenceNumber: string) {
    const web = this.frontendBaseUrl();
    const ref = encodeURIComponent(referenceNumber);
    return {
      return_url: `${web}/pay/${ref}?status=success`,
      cancel_url: `${web}/pay/${ref}?status=cancelled`,
      notify_url: `${apiPublicBaseUrl(this.config)}/payments/payfast/itn`,
    };
  }

  private frontendBaseUrl(): string {
    return (
      this.config.get<string>('FRONTEND_URL') ||
      this.config.get<string>('APP_URL') ||
      'http://localhost:3000'
    ).replace(/\/+$/, '');
  }
}
