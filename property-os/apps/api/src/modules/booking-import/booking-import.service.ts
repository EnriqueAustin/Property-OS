import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { addDays, todayIn } from '../../common/dates';
import { runSerializable } from '../../common/serializable';
import { AuditService } from '../audit/audit.service';
import { ChannexService } from '../channels/channex/channex.service';
import {
  Channel,
  ChannelStatus,
  ChannelType,
} from '../channels/entities/channel.entity';
import { SyncStatus } from '../channels/entities/sync-log.entity';
import { NamedRows, nameCells } from './columns';
import { decodeCsv, parseCsv } from './csv-parser';
import { findConflicts, KnownBooking, TakenNight } from './find-conflicts';
import { ImportRejected } from './import-rejected';
import {
  CheckedRow,
  ImportReport,
  ImportResult,
  isReady,
  toReport,
} from './import-row';
import { ImportRoom, readRows } from './read-rows';
import { findGuestsByEmail, saveRows, warnAboutOtherNames } from './save-rows';
import { templateCsv } from './template';

export const MAX_ROWS = 1000;
/** Channex takes availability for the coming year. */
const CHANNEL_DAYS = 365;

interface PropertyFacts {
  today: string;
  rooms: ImportRoom[];
}

interface Outcome {
  imported: ImportResult['imported'];
  rows: CheckedRow[];
  facts: PropertyFacts;
}

@Injectable()
export class BookingImportService {
  private readonly logger = new Logger(BookingImportService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
    private readonly channex: ChannexService,
  ) {}

  async template(propertyId: string): Promise<string> {
    const { rooms, today } = await this.loadProperty(
      this.dataSource.manager,
      propertyId,
    );
    return templateCsv(rooms[0]?.name, today);
  }

  async preview(propertyId: string, file: Buffer): Promise<ImportReport> {
    const named = this.readFile(file);
    const facts = await this.loadProperty(this.dataSource.manager, propertyId);
    const rows = await this.check(
      this.dataSource.manager,
      propertyId,
      named,
      facts,
    );
    return toReport(rows, named.ignoredColumns);
  }

  async import(
    propertyId: string,
    file: Buffer,
    options: { skipErrors: boolean; userId?: string },
  ): Promise<ImportResult> {
    const named = this.readFile(file);
    const outcome = await runSerializable(
      this.dataSource,
      async (manager): Promise<Outcome> => {
        // An import that waited here still sees the data from before the wait. Its writes
        // then fail as a serialization conflict, and the retry sees what the other one saved.
        await manager.query(
          `SELECT pg_advisory_xact_lock(hashtext('booking-import'), hashtext($1))`,
          [propertyId],
        );
        const facts = await this.loadProperty(manager, propertyId);
        const rows = await this.check(manager, propertyId, named, facts);
        const ready = rows.filter(isReady);
        if (
          !ready.length ||
          (ready.length < rows.length && !options.skipErrors)
        ) {
          throw new ImportRejected(
            ready.length
              ? `${rows.length - ready.length} of ${rows.length} bookings have a problem. Nothing was imported.`
              : 'None of these bookings can be imported.',
            toReport(rows, named.ignoredColumns),
          );
        }
        return {
          imported: await saveRows(manager, propertyId, ready),
          rows,
          facts,
        };
      },
    );

    const saved = outcome.rows.filter(isReady);
    const skipped = outcome.rows
      .filter((row) => !isReady(row))
      .map((row) => row.shown);
    await this.logImport(propertyId, options.userId, saved, skipped.length);
    return {
      imported: outcome.imported,
      skipped,
      channelsNeedSync: !(await this.tellChannels(
        propertyId,
        saved,
        outcome.facts,
      )),
    };
  }

  private readFile(file: Buffer): NamedRows {
    const named = nameCells(parseCsv(decodeCsv(file)));
    if (named.rows.length > MAX_ROWS) {
      throw new BadRequestException(
        `The file has ${named.rows.length} bookings. Split it into files of ${MAX_ROWS} or fewer.`,
      );
    }
    return named;
  }

  private async loadProperty(
    manager: EntityManager,
    propertyId: string,
  ): Promise<PropertyFacts> {
    const [property]: { timezone: string | null }[] = await manager.query(
      `SELECT timezone FROM properties WHERE id = $1`,
      [propertyId],
    );
    if (!property) throw new NotFoundException('Property not found');
    const rooms: ImportRoom[] = await manager.query(
      `SELECT r.id, r.name, r.room_type_id, t.max_occupancy
         FROM rooms r JOIN room_types t ON t.id = r.room_type_id
        WHERE r.property_id = $1 AND r.is_active
        ORDER BY r.sort_order, r.name, r.id`,
      [propertyId],
    );
    return { today: todayIn(property.timezone), rooms };
  }

  private async check(
    manager: EntityManager,
    propertyId: string,
    named: NamedRows,
    { rooms, today }: PropertyFacts,
  ): Promise<CheckedRow[]> {
    const rows = readRows(named.rows, rooms, today);
    const from =
      rows
        .map((row) => row.shown.checkIn)
        .reduce((a, b) => (b && (!a || b < a) ? b : a), null) ?? today;

    const known: KnownBooking[] = await manager.query(
      `SELECT b.reference_number, b.room_id, b.check_in::text AS check_in, b.check_out::text AS check_out,
              b.status, b.source, b.source_ref, b.internal_notes, g.email AS guest_email,
              CONCAT_WS(' ', g.first_name, g.last_name) AS guest_name
         FROM bookings b JOIN guests g ON g.id = b.guest_id
        WHERE b.property_id = $1
          AND (b.check_out > $2 OR b.source_ref LIKE 'import:%' OR b.internal_notes LIKE '%Previous reference: %')
        ORDER BY b.created_at, b.id`,
      [propertyId, from],
    );
    const takenNights: TakenNight[] = await manager.query(
      `SELECT a.room_id, a.date::text AS date
         FROM room_availability a JOIN rooms r ON r.id = a.room_id
        WHERE r.property_id = $1 AND a.date >= $2 AND a.status <> 'available'
        ORDER BY a.date`,
      [propertyId, from],
    );
    findConflicts(rows, known, takenNights);
    const ready = rows.filter(isReady);
    warnAboutOtherNames(
      ready,
      await findGuestsByEmail(manager, propertyId, ready),
    );
    return rows;
  }

  private async logImport(
    propertyId: string,
    userId: string | undefined,
    saved: CheckedRow[],
    skipped: number,
  ) {
    try {
      await this.audit.log({
        propertyId,
        userId,
        action: 'import',
        entityType: 'booking',
        newValues: {
          imported: saved.length,
          skipped,
          withPayment: saved.filter((row) => row.paidCents > 0).length,
        },
      });
    } catch (err) {
      this.logger.error(
        `Audit log for a booking import in property ${propertyId} failed: ${err}`,
      );
    }
  }

  /**
   * Sends the new availability to Channex, without the booking event that would
   * also email guests. Other channels read or receive the calendar on their own
   * schedule. Returns false when a connected channel still shows the old rooms.
   */
  private async tellChannels(
    propertyId: string,
    saved: CheckedRow[],
    facts: PropertyFacts,
  ): Promise<boolean> {
    try {
      const channels = await this.dataSource.getRepository(Channel).find({
        where: { property_id: propertyId, type: ChannelType.CHANNEX },
        relations: ['mappings'],
      });
      const windows = this.windowsByRoomType(saved, facts);
      let allTold = true;
      for (const channel of channels) {
        if (
          !channel.channex_property_id ||
          channel.status === ChannelStatus.DISCONNECTED
        )
          continue;
        const mapped = [...windows].filter(([roomTypeId]) =>
          channel.mappings.some(
            (m) =>
              m.room_type_id === roomTypeId &&
              m.is_active &&
              m.channex_room_type_id,
          ),
        );
        for (const [roomTypeId, { from, to }] of mapped) {
          if (channel.status === ChannelStatus.PAUSED) {
            allTold = false;
            continue;
          }
          const log = await this.channex.pushRoomTypeWindow(
            channel,
            roomTypeId,
            from,
            to,
          );
          if (log.status !== SyncStatus.SUCCESS) allTold = false;
        }
      }
      return allTold;
    } catch (err) {
      this.logger.error(
        `Channel update after a booking import in property ${propertyId} failed: ${err}`,
      );
      return false;
    }
  }

  private windowsByRoomType(
    saved: CheckedRow[],
    { rooms, today }: PropertyFacts,
  ) {
    const typeOf = new Map(rooms.map((room) => [room.id, room.room_type_id]));
    const last = addDays(today, CHANNEL_DAYS);
    const windows = new Map<string, { from: string; to: string }>();
    for (const { roomId, shown } of saved) {
      const from = shown.checkIn! > today ? shown.checkIn! : today;
      const to = shown.checkOut! < last ? shown.checkOut! : last;
      if (from > to) continue;
      const typeId = typeOf.get(roomId!)!;
      const window = windows.get(typeId);
      windows.set(typeId, {
        from: window && window.from < from ? window.from : from,
        to: window && window.to > to ? window.to : to,
      });
    }
    return windows;
  }
}
