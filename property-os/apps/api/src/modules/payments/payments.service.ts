import {
  BadRequestException,
  Injectable,
  Logger,
  Optional,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { DataSource, EntityManager, In, Repository } from 'typeorm';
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
import { DEFAULT_TIMEZONE, todayIn } from '../../common/dates';
import { Property } from '../properties/entities/property.entity';
import {
  ConfirmEftPaymentDto,
  InitiateEftPaymentDto,
  InitiatePayfastPaymentDto,
  RecordManualPaymentDto,
} from './dto/create-payment.dto';
import { UpdatePaymentSettingsDto } from './dto/payment-settings.dto';
import {
  PayfastUnreachableError,
  buildPayfastRedirectUrl,
  isPayfastAddress,
  validatePayfastItn,
  verifyPayfastSignature,
} from './utils/payfast.util';
import {
  PAYMENT_EVENTS,
  PaymentCompletedEvent,
  PaymentFailedEvent,
  PaymentUnmatchedEvent,
} from './events/payment.events';
import { computeLedger, computeLedgers, ledgerToMoney } from './utils/ledger';
import { fromCents, toCents } from './utils/money';
import { apiPublicBaseUrl } from './utils/urls';
import { EmailProvider } from '../notifications/providers/email.provider';
import { escapeHtml, safeUrl } from '../notifications/templates/html-escape.util';

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const has = (value?: string | null) => !!value?.trim();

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
    const settings = await this.getSettings(propertyId);
    if (!settings.payfast_enabled) {
      throw new BadRequestException('PayFast is not enabled for this property');
    }
    return this.startPayfast(propertyId, settings, dto);
  }

  async initiateSnapscan(propertyId: string, dto: InitiatePayfastPaymentDto) {
    const settings = await this.getSettings(propertyId);
    if (!settings.payfast_enabled || !settings.snapscan_enabled) {
      throw new BadRequestException('SnapScan is not enabled for this property');
    }
    const started = await this.startPayfast(propertyId, settings, dto, 'snapscan');
    return { ...started, paymentMethod: 'snapscan' };
  }

  private async startPayfast(
    propertyId: string,
    settings: PaymentSettings,
    dto: InitiatePayfastPaymentDto,
    method?: 'snapscan',
  ) {
    if (!settings.payfast_merchant_id || !settings.payfast_merchant_key) {
      throw new BadRequestException('PayFast is missing its merchant ID or key. Add them in Settings, Payments.');
    }
    const booking = await this.getBookingForProperty(dto.bookingId, propertyId);
    if (booking.currency && booking.currency !== 'ZAR') {
      throw new BadRequestException(`PayFast only takes rand, and this booking is in ${booking.currency}`);
    }
    const amount = dto.amount ?? (await this.calcAmount(propertyId, booking, dto.paymentType));

    const saved = await this.paymentsRepo.save(
      this.paymentsRepo.create({
        booking_id: booking.id,
        property_id: propertyId,
        amount,
        currency: booking.currency,
        payment_type: dto.paymentType,
        status: PaymentStatus.PENDING,
        provider: PaymentProvider.PAYFAST,
        provider_data: method ? { payment_method: method } : undefined,
      }),
    );

    const { url, signature } = buildPayfastRedirectUrl(
      {
        merchant_id: settings.payfast_merchant_id,
        merchant_key: settings.payfast_merchant_key,
        ...this.payfastUrls(booking.reference_number),
        name_first: (booking.guest?.first_name || 'Guest').slice(0, 100),
        name_last: (booking.guest?.last_name || '').slice(0, 100),
        email_address: booking.guest?.email || '',
        m_payment_id: saved.id,
        amount: amount.toFixed(2),
        item_name: `Booking ${booking.reference_number}`,
        item_description: `${dto.paymentType} for ${booking.nights} night(s)`,
        payment_method: method === 'snapscan' ? 'ss' : undefined,
      },
      settings.payfast_passphrase,
      settings.payfast_sandbox,
    );

    saved.provider_data = { ...(saved.provider_data || {}), signature };
    await this.paymentsRepo.save(saved);

    return { paymentId: saved.id, redirectUrl: url, amount, sandbox: settings.payfast_sandbox };
  }

  // -- PayFast ITN webhook (Instant Transaction Notification) -----------------

  /**
   * Records what PayFast says happened to a payment. Returning normally tells
   * PayFast "received"; throwing makes it send the notification again later.
   */
  async handlePayfastItn(body: Record<string, string>, sourceIp: string) {
    const paymentId = body?.m_payment_id;
    const payment = UUID.test(paymentId ?? '')
      ? await this.paymentsRepo.findOne({ where: { id: paymentId } })
      : null;
    if (!payment) {
      this.logger.warn(`ITN for unknown payment from ${sourceIp}`);
      return;
    }
    if (payment.status === PaymentStatus.COMPLETED) {
      this.logger.log(`ITN replay for already-completed payment ${paymentId}, ignored`);
      return;
    }

    const settings = await this.getSettings(payment.property_id);
    if (!settings.payfast_merchant_id || body.merchant_id !== settings.payfast_merchant_id.trim()) {
      this.logger.warn(`ITN for payment ${paymentId} names a different merchant, rejected`);
      return;
    }

    const signatureValid = verifyPayfastSignature(body, settings.payfast_passphrase);
    const amountValid = !!body.amount_gross && toCents(body.amount_gross) === toCents(payment.amount);

    let genuine: boolean;
    try {
      genuine = await validatePayfastItn(body, settings.payfast_sandbox);
    } catch (err) {
      if (!(err instanceof PayfastUnreachableError)) throw err;
      this.logger.error(`Could not check ITN for payment ${paymentId} with PayFast: ${err.message}`);
      throw new ServiceUnavailableException('PayFast could not be reached to check this notification');
    }
    if (!genuine) {
      this.logger.warn(`PayFast did not recognise the ITN for payment ${paymentId}, rejected`);
      return;
    }

    if (!signatureValid || !amountValid) {
      const problem = signatureValid
        ? `PayFast reported R ${body.amount_gross}, but R ${Number(payment.amount).toFixed(2)} was requested`
        : 'the PayFast passphrase in Settings does not match the one on your PayFast account';
      this.logger.error(`Payment ${paymentId} was not recorded: ${problem}`);
      if (body.payment_status === 'COMPLETE') {
        this.eventEmitter.emit(
          PAYMENT_EVENTS.UNMATCHED,
          new PaymentUnmatchedEvent(payment.property_id, payment.booking_id, payment.id, body.amount_gross, problem),
        );
      }
      return;
    }

    // Published ranges change and proxies hide the caller, so an unknown address is
    // only reported: PayFast itself has already vouched for the notification above.
    if (!settings.payfast_sandbox && !(await isPayfastAddress(sourceIp))) {
      this.logger.warn(`ITN for payment ${paymentId} came from ${sourceIp}, not a known PayFast address`);
    }

    const payfastStatus = body.payment_status;
    const mergedProviderData = { ...(payment.provider_data || {}), itn: body };

    if (payfastStatus === 'COMPLETE') {
      const recorded = await this.dataSource.transaction(async (manager) => {
        const result = await manager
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
        if (!result.affected) return false;
        await this.shareGroupDeposit(manager, payment, body.pf_payment_id);
        return true;
      });
      if (!recorded) return;

      this.logger.log(`Payment ${paymentId} completed via PayFast`);
      this.eventEmitter.emit(
        PAYMENT_EVENTS.COMPLETED,
        new PaymentCompletedEvent(payment.booking_id, Number(payment.amount), 'PayFast'),
      );
      return;
    }

    payment.provider_ref = body.pf_payment_id;
    payment.provider_data = mergedProviderData;

    if (payfastStatus === 'FAILED' || payfastStatus === 'CANCELLED') {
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

  /**
   * One card payment covers the deposit of every room in a group booking. Splits
   * it into one payment per room, so each room's balance is right.
   */
  private async shareGroupDeposit(manager: EntityManager, payment: Payment, providerRef?: string) {
    if (payment.payment_type !== PaymentType.DEPOSIT) return;
    const rooms: { id: string; owed_cents: string }[] = await manager.query(
      `SELECT b.id, GREATEST(ROUND(COALESCE(b.deposit_amount, 0) * 100) - COALESCE(
                (SELECT SUM(ROUND(p.amount * 100) * CASE WHEN p.payment_type = 'refund' THEN -1 ELSE 1 END)
                   FROM payments p
                  WHERE p.booking_id = b.id AND p.status = 'completed' AND p.id <> $2), 0), 0)::bigint AS owed_cents
         FROM bookings b
        WHERE b.group_id = (SELECT group_id FROM bookings WHERE id = $1) AND b.id <> $1
          AND (b.status <> 'cancelled' OR b.cancellation_reason LIKE 'Auto-cancelled:%')
        ORDER BY b.group_index`,
      [payment.booking_id, payment.id],
    );
    if (!rooms.length) return;
    const [own] = await manager.query(
      `SELECT ROUND(COALESCE(deposit_amount, 0) * 100)::bigint AS cents FROM bookings WHERE id = $1`,
      [payment.booking_id],
    );
    let spare = toCents(payment.amount) - Number(own.cents);
    const shares: Payment[] = [];
    for (const room of rooms) {
      const cents = Math.min(Number(room.owed_cents), spare);
      if (cents <= 0) continue;
      spare -= cents;
      shares.push(
        manager.create(Payment, {
          booking_id: room.id,
          property_id: payment.property_id,
          amount: fromCents(cents),
          currency: payment.currency,
          payment_type: PaymentType.DEPOSIT,
          status: PaymentStatus.COMPLETED,
          provider: payment.provider,
          provider_ref: providerRef,
          provider_data: { shared_from: payment.id },
          paid_at: new Date(),
        }),
      );
    }
    if (!shares.length) return;
    await manager.save(Payment, shares);
    const moved = shares.reduce((sum, s) => sum + toCents(s.amount), 0);
    await manager.update(Payment, payment.id, { amount: fromCents(toCents(payment.amount) - moved) });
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

    const saved = await this.saveReceivedPayment(payment, true);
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
  private async saveReceivedPayment(payment: Payment, coversGroup = false): Promise<Payment> {
    const booking = await this.bookingsRepo.findOne({
      where: { id: payment.booking_id, property_id: payment.property_id },
    });
    const save = async (manager: EntityManager) => {
      const row = await manager.save(Payment, payment);
      if (coversGroup) await this.shareGroupDeposit(manager, row);
      return row;
    };
    if (!isAutoCancelled(booking)) {
      return coversGroup && booking?.group_id ? this.dataSource.transaction(save) : this.paymentsRepo.save(payment);
    }

    const { saved, reinstated } = await this.dataSource.transaction(async (manager) => ({
      reinstated: await reinstateAutoCancelled(manager, payment.booking_id),
      saved: await save(manager),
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

    const missing = [
      ...(settings.payfast_enabled
        ? [
            !has(settings.payfast_merchant_id) && 'PayFast merchant ID',
            !has(settings.payfast_merchant_key) && 'PayFast merchant key',
          ]
        : []),
      ...(settings.eft_enabled
        ? [
            !has(settings.eft_bank_name) && 'bank name',
            !has(settings.eft_account_holder) && 'account holder',
            !has(settings.eft_account_number) && 'account number',
            !has(settings.eft_branch_code) && 'branch code',
          ]
        : []),
    ].filter(Boolean);
    if (missing.length) {
      throw new BadRequestException(`Guests could not pay yet. Still needed: ${missing.join(', ')}`);
    }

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
    const property = await this.propertiesRepo.findOne({ where: { id: propertyId } });
    const today = Date.parse(todayIn(property?.timezone));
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
          daysUntilCheckIn: Math.round((Date.parse(booking.check_in) - today) / 86_400_000),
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
        const result = await this.emailProvider.send({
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
        emailed = result.success;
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

  /** Which methods a guest can really use: switched on and fully filled in. */
  async getPublicPaymentMethods(propertyId: string) {
    const s = await this.getSettings(propertyId);
    const payfast = s.payfast_enabled && has(s.payfast_merchant_id) && has(s.payfast_merchant_key);
    return {
      payfast: !!payfast,
      snapscan: !!payfast && !!s.snapscan_enabled,
      eft: !!s.eft_enabled && has(s.eft_account_number),
      testMode: !!payfast && !!s.payfast_sandbox,
    };
  }

  /** What a guest should pay next: the deposit while it is outstanding, then the balance. */
  async nextPaymentType(booking: Booking): Promise<PaymentType> {
    if (booking.status !== BookingStatus.PENDING) return PaymentType.BALANCE;
    return (await this.depositOwedCents(booking)) > 0 ? PaymentType.DEPOSIT : PaymentType.BALANCE;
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
   *   deposit -> what is still owed on the deposit, for every room of a group (legacy fallback 50% of room total)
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
      if (Number(booking.deposit_amount) > 0) {
        const owed = await this.depositOwedCents(booking);
        if (owed <= 0) throw new BadRequestException('The deposit for this booking has already been paid');
        return fromCents(owed);
      }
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

  private async depositOwedCents(booking: Booking): Promise<number> {
    const rooms = booking.group_id
      ? (await this.bookingsRepo.find({ where: { group_id: booking.group_id } })).filter(
          (b) => b.id === booking.id || b.status !== BookingStatus.CANCELLED,
        )
      : [booking];
    const received = await this.paymentsRepo.find({
      where: { booking_id: In(rooms.map((b) => b.id)), status: PaymentStatus.COMPLETED },
    });
    const paid = received.reduce(
      (sum, p) => sum + (p.payment_type === PaymentType.REFUND ? -1 : 1) * toCents(p.amount),
      0,
    );
    return rooms.reduce((sum, b) => sum + toCents(b.deposit_amount || 0), 0) - paid;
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
