import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { DataSource, Repository } from 'typeorm';
import { Refund, RefundStatus } from './entities/refund.entity';
import {
  Payment,
  PaymentProvider,
  PaymentStatus,
  PaymentType,
} from './entities/payment.entity';
import { PaymentSettings } from './entities/payment-settings.entity';
import { Booking } from '../bookings/entities/booking.entity';
import { CreateRefundDto, ApproveRefundDto, RejectRefundDto } from './dto/refund.dto';
import { PAYMENT_EVENTS, PaymentRefundedEvent } from './events/payment.events';
import { refundPayfastPayment } from './utils/payfast.util';
import { fromCents, toCents } from './utils/money';
import { getRoleDefaultPermissions, Permission } from '../../common/permissions/permissions.enum';

/** How long a payout may be in flight before staff can say how it ended. */
const PAYOUT_IN_FLIGHT_MS = 60_000;

const addNote = (refund: Refund, note: string) => (refund.notes ? `${refund.notes}\n${note}` : note);

/** How a given refund is actually settled. */
export type RefundMode = 'payfast_api' | 'manual';

@Injectable()
export class RefundsService {
  private readonly logger = new Logger(RefundsService.name);

  constructor(
    @InjectRepository(Refund)
    private refundsRepo: Repository<Refund>,
    @InjectRepository(Payment)
    private paymentsRepo: Repository<Payment>,
    @InjectRepository(PaymentSettings)
    private settingsRepo: Repository<PaymentSettings>,
    @InjectRepository(Booking)
    private bookingsRepo: Repository<Booking>,
    private eventEmitter: EventEmitter2,
    private dataSource: DataSource,
  ) {}

  async createRefund(propertyId: string, userId: string, dto: CreateRefundDto) {
    const booking = await this.bookingsRepo.findOne({
      where: { id: dto.bookingId, property_id: propertyId },
    });
    if (!booking) throw new NotFoundException('Booking not found');

    return this.dataSource.transaction(async (manager) => {
      const payment = await manager.findOne(Payment, {
        // N10: the payment must belong to the refund's booking, not just the property.
        where: { id: dto.originalPaymentId, property_id: propertyId, booking_id: dto.bookingId },
        // Makes simultaneous requests queue, so together they can't refund more than was paid.
        lock: { mode: 'pessimistic_write' },
      });
      if (!payment) throw new NotFoundException('Original payment not found');
      if (payment.status !== PaymentStatus.COMPLETED || payment.payment_type === PaymentType.REFUND) {
        throw new BadRequestException('Can only refund completed payments');
      }

      const existing = await manager.find(Refund, { where: { original_payment_id: payment.id } });
      const usedCents = existing
        .filter((r) => r.status !== RefundStatus.REJECTED && r.status !== RefundStatus.FAILED)
        .reduce((sum, r) => sum + toCents(r.amount), 0);
      if (usedCents + toCents(dto.amount) > toCents(payment.amount)) {
        throw new BadRequestException(
          `Refund amount exceeds available balance. Original: ${payment.amount}, already refunded/pending: ${fromCents(usedCents)}`,
        );
      }

      return manager.save(
        Refund,
        manager.create(Refund, {
          booking_id: dto.bookingId,
          property_id: propertyId,
          original_payment_id: dto.originalPaymentId,
          amount: dto.amount,
          currency: booking.currency,
          status: RefundStatus.REQUESTED,
          reason: dto.reason,
          reason_details: dto.reasonDetails,
          requested_by: userId,
          notes: dto.notes,
        }),
      );
    });
  }

  /** Whether anyone else at the property could approve this person's refund. */
  private async hasOtherApprover(propertyId: string, userId: string): Promise<boolean> {
    const members: { role: string; permissions: string[] | null }[] = await this.dataSource.query(
      `SELECT role, permissions FROM property_users WHERE property_id = $1 AND is_active AND user_id <> $2`,
      [propertyId, userId],
    );
    return members.some((m) =>
      (m.permissions?.length ? m.permissions : getRoleDefaultPermissions(m.role)).includes(
        Permission.PAYMENTS_MANAGE,
      ),
    );
  }

  async approveRefund(refundId: string, propertyId: string, userId: string, dto: ApproveRefundDto) {
    const refund = await this.getRefund(refundId, propertyId);
    if (refund.status !== RefundStatus.REQUESTED) {
      throw new BadRequestException('Refund is not in requested state');
    }
    // B15: separation of duties, wherever there is a second person to do the approving.
    const ownRequest = !!userId && refund.requested_by === userId;
    if (ownRequest && (await this.hasOtherApprover(propertyId, userId))) {
      throw new ForbiddenException({
        code: 'REFUND_SELF_APPROVAL',
        message: 'A refund must be approved by someone other than the person who requested it',
      });
    }

    refund.status = RefundStatus.APPROVED;
    refund.approved_by = userId;
    refund.approved_at = new Date();
    if (ownRequest) refund.notes = addNote(refund, 'Approved by the person who asked for it: nobody else at the property can approve refunds.');
    if (dto.notes) refund.notes = addNote(refund, dto.notes);

    return this.refundsRepo.save(refund);
  }

  async rejectRefund(refundId: string, propertyId: string, userId: string, dto: RejectRefundDto) {
    const refund = await this.getRefund(refundId, propertyId);
    if (refund.status !== RefundStatus.REQUESTED) {
      throw new BadRequestException('Refund is not in requested state');
    }

    refund.status = RefundStatus.REJECTED;
    refund.approved_by = userId;
    refund.notes = addNote(refund, `Rejected: ${dto.reason}`);

    return this.refundsRepo.save(refund);
  }

  /**
   * Decide how a refund will be settled, without performing it. Used by the
   * dashboard so it can tell the owner whether PayFast will be called
   * automatically or whether they must transfer the money themselves.
   */
  async getRefundMode(refundId: string, propertyId: string): Promise<{
    mode: RefundMode;
    provider: string | null;
    reason: string;
  }> {
    const refund = await this.getRefund(refundId, propertyId);
    const originalPayment = await this.paymentsRepo.findOne({
      where: { id: refund.original_payment_id },
    });
    return this.resolveRefundMode(originalPayment, propertyId);
  }

  private async resolveRefundMode(
    originalPayment: Payment | null,
    propertyId: string,
  ): Promise<{ mode: RefundMode; provider: string | null; reason: string }> {
    const provider = originalPayment?.provider ?? null;
    if (provider !== PaymentProvider.PAYFAST) {
      return {
        mode: 'manual',
        provider,
        reason: 'Non-PayFast payment — the owner issues the refund manually.',
      };
    }

    if (!originalPayment?.provider_ref) {
      return {
        mode: 'manual',
        provider,
        reason: 'No PayFast transaction id recorded — refund via the PayFast dashboard.',
      };
    }

    const settings = await this.settingsRepo.findOne({
      where: { property_id: propertyId },
    });
    if (!settings?.payfast_merchant_id || !settings?.payfast_passphrase) {
      return {
        mode: 'manual',
        provider,
        reason:
          'PayFast merchant id / passphrase not configured — the refund API is unavailable.',
      };
    }

    return {
      mode: 'payfast_api',
      provider,
      reason: 'PayFast refund API is configured for this property.',
    };
  }

  async processRefund(refundId: string, propertyId: string, userId: string) {
    const refund = await this.getRefund(refundId, propertyId);
    if (refund.status !== RefundStatus.APPROVED) {
      throw new BadRequestException('Refund must be approved before processing');
    }

    const started = { status: RefundStatus.PROCESSING, processed_by: userId, processed_at: new Date() };
    const claimed = await this.refundsRepo.update({ id: refund.id, status: RefundStatus.APPROVED }, started);
    if (!claimed.affected) throw new ConflictException('This refund is already being paid out');
    Object.assign(refund, started);

    const originalPayment = await this.paymentsRepo.findOne({
      where: { id: refund.original_payment_id },
    });
    const { mode } = await this.resolveRefundMode(originalPayment, propertyId);

    if (mode === 'payfast_api') {
      const settings = await this.settingsRepo.findOne({
        where: { property_id: propertyId },
      });

      const result = await refundPayfastPayment({
        pfPaymentId: originalPayment!.provider_ref,
        merchantId: settings!.payfast_merchant_id,
        passphrase: settings!.payfast_passphrase,
        amount: Number(refund.amount),
        reason: refund.reason_details || refund.reason,
        sandbox: settings!.payfast_sandbox,
      });

      if (!result.success && result.uncertain) {
        refund.provider_data = { mode, error: result.error };
        refund.notes = addNote(
          refund,
          'PayFast did not answer, so this refund may already have been paid. Check the PayFast dashboard before doing anything else.',
        );
        this.logger.error(`PayFast refund ${refund.id} has an unknown outcome: ${result.error}`);
        return this.refundsRepo.save(refund);
      }

      if (!result.success) {
        // Leave it clearly FAILED so the owner can retry or refund manually.
        refund.status = RefundStatus.FAILED;
        refund.provider_data = { mode, error: result.error, response: result.data };
        refund.notes = addNote(refund, `PayFast refund API failed: ${result.error}`);
        const saved = await this.refundsRepo.save(refund);
        this.logger.warn(`PayFast refund ${refund.id} failed: ${result.error}`);
        return saved;
      }

      if (result.providerRef) refund.provider_ref = result.providerRef;
      refund.provider_data = { mode, response: result.data };
      await this.refundsRepo.save(refund);
      this.logger.log(`PayFast refund ${refund.id} accepted by PayFast`);
      return this.completeRefund(refundId, propertyId);
    }

    // Manual mode: there is no automated transfer — the owner settles the money
    // (bank/EFT or the PayFast dashboard). We record it as completed so the
    // booking balance reflects reality.
    refund.provider_data = { mode };
    refund.notes = addNote(refund, 'Paid back by hand, outside Property OS.');
    await this.refundsRepo.save(refund);
    this.logger.log(`Manual refund ${refund.id} — owner settles the transfer`);
    return this.completeRefund(refundId, propertyId);
  }

  /** Staff say how a payout with an unknown outcome ended. */
  async settleRefund(refundId: string, propertyId: string, paid: boolean) {
    const refund = await this.getRefund(refundId, propertyId);
    const inFlight = Date.now() - new Date(refund.processed_at ?? 0).getTime() < PAYOUT_IN_FLIGHT_MS;
    if (refund.status !== RefundStatus.PROCESSING || inFlight) {
      throw new BadRequestException('This refund is not waiting for an answer');
    }
    if (paid) return this.completeRefund(refundId, propertyId);
    const notes = addNote(refund, 'Checked with PayFast: the money was not sent.');
    await this.refundsRepo.update(
      { id: refund.id, status: RefundStatus.PROCESSING },
      { status: RefundStatus.FAILED, notes },
    );
    return this.getRefund(refundId, propertyId);
  }

  async completeRefund(refundId: string, propertyId: string) {
    const refund = await this.getRefund(refundId, propertyId);
    if (refund.status !== RefundStatus.PROCESSING && refund.status !== RefundStatus.APPROVED) {
      throw new BadRequestException('Refund is not in a processable state');
    }

    const done = { status: RefundStatus.COMPLETED, completed_at: new Date() };
    await this.dataSource.transaction(async (manager) => {
      const claimed = await manager.update(Refund, { id: refund.id, status: refund.status }, done);
      if (!claimed.affected) throw new ConflictException('This refund has already been completed');
      await manager.save(
        Payment,
        manager.create(Payment, {
          booking_id: refund.booking_id,
          property_id: refund.property_id,
          amount: refund.amount,
          currency: refund.currency,
          payment_type: PaymentType.REFUND,
          status: PaymentStatus.COMPLETED,
          paid_at: new Date(),
          refunded_at: new Date(),
          notes: `Refund ${refund.id}: ${refund.reason}`,
        }),
      );
    });
    Object.assign(refund, done);

    this.eventEmitter.emit(
      PAYMENT_EVENTS.REFUNDED,
      new PaymentRefundedEvent(refund.booking_id, Number(refund.amount), refund.reason),
    );

    this.logger.log(`Refund ${refundId} completed: ${refund.currency} ${refund.amount}`);
    return refund;
  }

  async listRefunds(propertyId: string, query: { status?: string; page?: number; limit?: number }) {
    const page = query.page ?? 1;
    const limit = Math.min(query.limit ?? 20, 100);

    const qb = this.refundsRepo
      .createQueryBuilder('r')
      .leftJoinAndSelect('r.booking', 'b')
      .leftJoinAndSelect('r.original_payment', 'p')
      .where('r.property_id = :propertyId', { propertyId });

    if (query.status) {
      qb.andWhere('r.status = :status', { status: query.status });
    }

    qb.orderBy('r.created_at', 'DESC')
      .skip((page - 1) * limit)
      .take(limit);

    const [data, total] = await qb.getManyAndCount();
    return {
      data,
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  async getRefundById(refundId: string, propertyId: string) {
    return this.getRefund(refundId, propertyId);
  }

  /**
   * Whether this property can settle PayFast refunds automatically via the
   * PayFast refund API, plus a human-readable explanation for the dashboard.
   */
  async getRefundCapability(propertyId: string, userId?: string) {
    const settings = await this.settingsRepo.findOne({
      where: { property_id: propertyId },
    });
    const payfastApiEnabled = !!(
      settings?.payfast_enabled &&
      settings?.payfast_merchant_id &&
      settings?.payfast_passphrase
    );

    return {
      payfastApiEnabled,
      canApproveOwn: !!userId && !(await this.hasOtherApprover(propertyId, userId)),
      message: payfastApiEnabled
        ? 'PayFast card payments are refunded automatically through the PayFast refund API when you process them. EFT, cash and card-machine payments are settled manually by you and only recorded here.'
        : 'Refunds are manual: processing a refund records it here, but you transfer the money yourself via your bank or the PayFast dashboard. Add a PayFast merchant ID and passphrase in Payment Settings to enable automatic PayFast refunds.',
    };
  }

  private async getRefund(refundId: string, propertyId: string): Promise<Refund> {
    const refund = await this.refundsRepo.findOne({
      where: { id: refundId, property_id: propertyId },
      relations: ['booking', 'original_payment'],
    });
    if (!refund) throw new NotFoundException('Refund not found');
    return refund;
  }
}
