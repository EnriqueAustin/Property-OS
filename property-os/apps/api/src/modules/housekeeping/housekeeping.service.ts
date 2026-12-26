import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { OnEvent } from '@nestjs/event-emitter';
import { HousekeepingTask, TaskStatus, TaskType, TaskPriority } from './entities/housekeeping-task.entity';
import { CreateHousekeepingTaskDto, UpdateHousekeepingTaskDto } from './dto/housekeeping-task.dto';
import { Booking } from '../bookings/entities/booking.entity';
import { addDays, todayIn } from '../../common/dates';

@Injectable()
export class HousekeepingService {
  private readonly logger = new Logger(HousekeepingService.name);

  constructor(
    @InjectRepository(HousekeepingTask)
    private tasksRepo: Repository<HousekeepingTask>,
    @InjectRepository(Booking)
    private bookingsRepo: Repository<Booking>,
    private dataSource: DataSource,
  ) {}

  /**
   * Room/booking ids come from the client, so they must belong to the
   * property in the URL before they are stored or used to block availability
   * (audit N2).
   */
  private async assertRefsInProperty(
    propertyId: string,
    refs: { room_id?: string | null; booking_id?: string | null },
  ): Promise<void> {
    if (refs.room_id) {
      const rows = await this.dataSource.query(
        'SELECT 1 FROM rooms WHERE id = $1 AND property_id = $2 LIMIT 1',
        [refs.room_id, propertyId],
      );
      if (!rows?.length) throw new BadRequestException('Room does not belong to this property');
    }
    if (refs.booking_id) {
      const booking = await this.bookingsRepo.findOne({
        where: { id: refs.booking_id, property_id: propertyId },
        select: ['id'],
      });
      if (!booking) throw new BadRequestException('Booking does not belong to this property');
    }
  }

  async create(propertyId: string, dto: CreateHousekeepingTaskDto): Promise<HousekeepingTask> {
    await this.assertRefsInProperty(propertyId, dto);
    const task = this.tasksRepo.create({ ...dto, property_id: propertyId });
    const saved = await this.tasksRepo.save(task);

    if (dto.blocks_room && dto.room_id && dto.task_type === TaskType.MAINTENANCE) {
      await this.blockRoomForMaintenance(propertyId, dto.room_id, dto.due_date);
    }

    return saved;
  }

  async list(propertyId: string, filters?: { status?: TaskStatus; date?: string; room_id?: string }) {
    const qb = this.tasksRepo
      .createQueryBuilder('t')
      .leftJoinAndSelect('t.room', 'room')
      .leftJoinAndSelect('t.booking', 'booking')
      .where('t.property_id = :propertyId', { propertyId })
      .orderBy('t.due_date', 'ASC')
      .addOrderBy("CASE t.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END", 'ASC')
      .addOrderBy('t.id', 'ASC');

    if (filters?.status) {
      qb.andWhere('t.status = :status', { status: filters.status });
    }
    if (filters?.date) {
      qb.andWhere('t.due_date = :date', { date: filters.date });
    }
    if (filters?.room_id) {
      qb.andWhere('t.room_id = :roomId', { roomId: filters.room_id });
    }

    return qb.getMany();
  }

  async update(
    taskId: string,
    propertyId: string,
    dto: UpdateHousekeepingTaskDto,
  ): Promise<HousekeepingTask> {
    const task = await this.tasksRepo.findOne({
      where: { id: taskId, property_id: propertyId },
    });
    if (!task) throw new NotFoundException('Task not found');

    if (dto.status === TaskStatus.COMPLETED && task.status !== TaskStatus.COMPLETED) {
      task.completed_at = new Date();
    }
    Object.assign(task, dto);
    return this.tasksRepo.save(task);
  }

  async remove(taskId: string, propertyId: string): Promise<void> {
    const task = await this.tasksRepo.findOne({
      where: { id: taskId, property_id: propertyId },
    });
    if (!task) throw new NotFoundException('Task not found');
    await this.tasksRepo.remove(task);
  }

  async getStats(propertyId: string, date?: string) {
    const qb = this.tasksRepo
      .createQueryBuilder('t')
      .select('t.status', 'status')
      .addSelect('COUNT(*)', 'count')
      .where('t.property_id = :propertyId', { propertyId })
      .groupBy('t.status');

    if (date) {
      qb.andWhere('t.due_date = :date', { date });
    }

    const rows = await qb.getRawMany();
    return {
      pending: Number(rows.find((r) => r.status === 'pending')?.count ?? 0),
      in_progress: Number(rows.find((r) => r.status === 'in_progress')?.count ?? 0),
      completed: Number(rows.find((r) => r.status === 'completed')?.count ?? 0),
      skipped: Number(rows.find((r) => r.status === 'skipped')?.count ?? 0),
    };
  }

  @OnEvent('booking.checked_out')
  async onCheckout(payload: { bookingId: string }) {
    const booking = await this.bookingsRepo.findOne({
      where: { id: payload.bookingId },
      relations: ['room', 'property'],
    });
    if (!booking || !booking.room_id) return;

    const existing = await this.tasksRepo.findOne({
      where: {
        booking_id: booking.id,
        task_type: TaskType.CHECKOUT_CLEAN,
      },
    });
    if (existing) return;

    const task = this.tasksRepo.create({
      property_id: booking.property_id,
      room_id: booking.room_id,
      booking_id: booking.id,
      task_type: TaskType.CHECKOUT_CLEAN,
      title: `Checkout clean — ${booking.room?.name || 'Room'}`,
      due_date: todayIn(booking.property?.timezone),
      priority: TaskPriority.HIGH,
      status: TaskStatus.PENDING,
    });
    await this.tasksRepo.save(task);
  }

  async getMaintenanceSummary(propertyId: string) {
    const result = await this.tasksRepo
      .createQueryBuilder('t')
      .select('t.status', 'status')
      .addSelect('COUNT(*)', 'count')
      .addSelect('COALESCE(SUM(t.actual_cost), 0)', 'total_cost')
      .where('t.property_id = :propertyId', { propertyId })
      .andWhere('t.task_type = :type', { type: TaskType.MAINTENANCE })
      .groupBy('t.status')
      .getRawMany();

    return {
      tasks: result.map((r) => ({
        status: r.status,
        count: parseInt(r.count, 10),
        totalCost: parseFloat(r.total_cost),
      })),
      totalMaintenanceCost: result.reduce((s, r) => s + parseFloat(r.total_cost), 0),
    };
  }

  async getPerformanceMetrics(propertyId: string) {
    const thirtyDaysAgo = addDays(await this.propertyToday(propertyId), -30);

    const completedTasks = await this.tasksRepo
      .createQueryBuilder('t')
      .select('t.assigned_to', 'staff')
      .addSelect('COUNT(*)', 'total_completed')
      .addSelect('AVG(EXTRACT(EPOCH FROM (t.completed_at - t.created_at)) / 60)', 'avg_minutes')
      .where('t.property_id = :propertyId', { propertyId })
      .andWhere('t.status = :status', { status: 'completed' })
      .andWhere('t.completed_at IS NOT NULL')
      .andWhere('t.completed_at >= t.created_at')
      .andWhere('t.due_date >= :since', { since: thirtyDaysAgo })
      .groupBy('t.assigned_to')
      .getRawMany();

    const dailyTrend = await this.tasksRepo
      .createQueryBuilder('t')
      .select('t.due_date', 'date')
      .addSelect('COUNT(*) FILTER (WHERE t.status = \'completed\')', 'completed')
      .addSelect('COUNT(*)', 'total')
      .where('t.property_id = :propertyId', { propertyId })
      .andWhere('t.due_date >= :since', { since: thirtyDaysAgo })
      .andWhere('t.task_type != :type', { type: 'maintenance' })
      .groupBy('t.due_date')
      .orderBy('t.due_date', 'ASC')
      .getRawMany();

    return {
      staffPerformance: completedTasks.map((r) => ({
        staff: r.staff || 'Unassigned',
        totalCompleted: parseInt(r.total_completed, 10),
        avgMinutes: r.avg_minutes ? Math.round(parseFloat(r.avg_minutes)) : null,
      })),
      dailyTrend: dailyTrend.map((r) => ({
        date: r.date,
        completed: parseInt(r.completed, 10),
        total: parseInt(r.total, 10),
      })),
    };
  }

  private async propertyToday(propertyId: string): Promise<string> {
    const rows = await this.dataSource.query('SELECT timezone FROM properties WHERE id = $1', [propertyId]);
    return todayIn(rows[0]?.timezone);
  }

  private async blockRoomForMaintenance(propertyId: string, roomId: string, date: string) {
    try {
      // Constrained to rooms of this property so a foreign room id can never
      // be blocked even if a caller skips the ownership check (audit N2).
      await this.dataSource.query(
        `UPDATE room_availability
         SET status = 'maintenance', updated_at = NOW()
         WHERE room_id = $1 AND date = $2 AND status = 'available'
           AND room_id IN (SELECT id FROM rooms WHERE property_id = $3)`,
        [roomId, date, propertyId],
      );
    } catch (err) {
      this.logger.warn(`Failed to block room ${roomId} for maintenance: ${err}`);
    }
  }

  @OnEvent('booking.created')
  async onBookingCreated(payload: { bookingId: string }) {
    const booking = await this.bookingsRepo.findOne({
      where: { id: payload.bookingId },
      relations: ['room'],
    });
    if (!booking || !booking.room_id) return;

    const task = this.tasksRepo.create({
      property_id: booking.property_id,
      room_id: booking.room_id,
      booking_id: booking.id,
      task_type: TaskType.CHECKIN_PREP,
      title: `Check-in prep — ${booking.room?.name || 'Room'}`,
      due_date: booking.check_in,
      priority: TaskPriority.NORMAL,
      status: TaskStatus.PENDING,
    });
    await this.tasksRepo.save(task);
  }
}
