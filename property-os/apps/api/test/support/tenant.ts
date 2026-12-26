import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { randomBytes, randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { addDays, DEFAULT_TIMEZONE, todayIn } from '../../src/common/dates';
import { http } from './http';

export type Role = 'owner' | 'manager' | 'staff' | 'housekeeping';
export const STAFF_ROLES: Role[] = ['manager', 'staff', 'housekeeping'];

type Row = Record<string, unknown> & { id: string };
export type Save = (
  entity: string,
  values: Record<string, unknown>,
) => Promise<Row>;

/** Dates as the seeded properties see them, which is not the UTC date late in the evening. */
export const day = (offset: number) => addDays(todayIn(DEFAULT_TIMEZONE), offset);

/** One customer: a property, its people, and at least one row of every record type. */
export interface Tenant {
  /** Appears in every seeded text value, so any leaked row is recognisable. */
  marker: string;
  slug: string;
  propertyId: string;
  users: Record<Role, { id: string; email: string; token: string }>;
  /** Named record ids, reference numbers and tokens. */
  ids: Record<string, string>;
  guestSession: (booking: 'stay' | 'otherStay') => string;
}

export async function registerUser(app: INestApplication, marker: string) {
  const email = `${marker.toLowerCase()}-${randomUUID().slice(0, 8)}@example.com`;
  const res = await http(app).post('/api/auth/register').send({
    email,
    password: 'Password1',
    first_name: marker,
    last_name: 'User',
    acceptTerms: true,
  });
  if (res.status !== 201)
    throw new Error(`register failed: ${res.status} ${res.text}`);
  const { user, tokens } = (
    res.body as {
      data: { user: { id: string }; tokens: { accessToken: string } };
    }
  ).data;
  return { id: user.id, email, token: tokens.accessToken };
}

function guestToken(
  app: INestApplication,
  booking: Row,
  email: string,
  propertyId: string,
) {
  return new JwtService({}).sign(
    {
      scope: 'guest',
      bookingId: booking.id,
      propertyId,
      referenceNumber: booking.reference_number,
      email,
    },
    {
      secret: process.env.GUEST_JWT_SECRET ?? process.env.JWT_SECRET,
      audience: 'guest',
    },
  );
}

export async function seedTenant(
  app: INestApplication,
  name: string,
): Promise<Tenant> {
  const marker = `${name}${randomBytes(4).toString('hex')}`;
  const dataSource = app.get(DataSource);
  const save: Save = async (entity, values) =>
    (await dataSource.getRepository(entity).save({ ...values })) as Row;

  const owner = await registerUser(app, marker);
  await dataSource
    .getRepository('Subscription')
    .upsert({ user_id: owner.id, plan_code: 'business', status: 'active' }, [
      'user_id',
    ]);

  const slug = marker.toLowerCase();
  const property = await save('Property', {
    name: `${marker} Lodge`,
    slug,
    property_type: 'guesthouse',
    is_published: true,
    is_active: true,
    email: `${slug}@example.com`,
    wifi_name: `${marker}-wifi`,
    wifi_password: `${marker}-wifi-secret`,
    photos: [`${slug}-property.jpg`],
  });
  const users = { owner } as Tenant['users'];
  const ids: Record<string, string> = { propertyPhoto: `${slug}-property.jpg` };
  await save('PropertyUser', {
    property_id: property.id,
    user_id: owner.id,
    role: 'owner',
  });
  for (const role of STAFF_ROLES) {
    users[role] = await registerUser(app, marker);
    const membership = await save('PropertyUser', {
      property_id: property.id,
      user_id: users[role].id,
      role,
    });
    ids[`${role}Membership`] = membership.id;
  }
  const spare = await registerUser(app, marker);
  ids.spareMembership = (
    await save('PropertyUser', {
      property_id: property.id,
      user_id: spare.id,
      role: 'staff',
    })
  ).id;

  const invited = await save('User', {
    email: `${slug}-invited@example.com`,
    first_name: marker,
    last_name: 'Invited',
  });
  ids.pendingMembership = (
    await save('PropertyUser', {
      property_id: property.id,
      user_id: invited.id,
      role: 'staff',
      is_active: false,
      accepted_at: null,
      invite_token_hash: randomBytes(32).toString('hex'),
      invite_expires_at: new Date(Date.now() + 3 * 86_400_000),
      invited_as: { first_name: marker, last_name: 'Invited' },
    })
  ).id;

  const scope = {
    save,
    marker,
    slug,
    propertyId: property.id,
    ids,
    ownerId: owner.id,
    managerId: users.manager.id,
  };
  await seedInventory(scope);
  const stays = await seedBookings(scope);
  await seedMoney(scope);
  await seedOperations(scope);
  await seedIntegrations(scope);

  return {
    marker,
    slug,
    propertyId: property.id,
    users,
    ids,
    guestSession: (booking) =>
      guestToken(app, stays[booking].row, stays[booking].email, property.id),
  };
}

interface Scope {
  save: Save;
  marker: string;
  slug: string;
  propertyId: string;
  ownerId: string;
  managerId: string;
  ids: Record<string, string>;
}

async function seedInventory({
  save,
  marker,
  slug,
  propertyId: property_id,
  ids,
}: Scope) {
  const roomType = async (key: string, photo: string) => {
    const row = await save('RoomType', {
      property_id,
      name: `${marker} ${key}`,
      base_price: 1000,
      max_occupancy: 4,
      photos: [photo],
    });
    ids[key] = row.id;
  };
  ids.roomTypePhoto = `${slug}-room-type.jpg`;
  ids.roomPhoto = `${slug}-room.jpg`;
  await roomType('roomType', ids.roomTypePhoto);
  await roomType('spareRoomType', `${slug}-spare-type.jpg`);
  await save('RoomAmenity', {
    room_type_id: ids.roomType,
    amenity: `${marker} fireplace`,
  });

  for (const key of ['room', 'secondRoom', 'spareRoom']) {
    const row = await save('Room', {
      property_id,
      room_type_id: ids.roomType,
      name: `${marker} ${key}`,
      photos: key === 'room' ? [ids.roomPhoto] : [],
    });
    ids[key] = row.id;
  }
  ids.closedRoom = (
    await save('Room', {
      property_id,
      room_type_id: ids.roomType,
      name: `${marker} closedRoom`,
      is_active: false,
    })
  ).id;
  await save('RoomAvailability', {
    room_id: ids.room,
    date: day(200),
    status: 'blocked',
  });

  const named = { property_id, room_type_id: ids.roomType };
  ids.ratePlan = (
    await save('RatePlan', { ...named, name: `${marker} plan` })
  ).id;
  ids.spareRatePlan = (
    await save('RatePlan', { ...named, name: `${marker} spare plan` })
  ).id;
  ids.ratePeriod = (
    await save('RatePeriod', {
      ...named,
      name: `${marker} season`,
      start_date: day(300),
      end_date: day(310),
      price_modifier: 10,
    })
  ).id;
  ids.pricingRule = (
    await save('PricingRule', {
      ...named,
      name: `${marker} weekend`,
      rule_type: 'weekend',
      modifier_percent: 5,
    })
  ).id;
  ids.promoCode = `${marker.toUpperCase()}10`;
  ids.promo = (
    await save('PromoCode', {
      property_id,
      code: ids.promoCode,
      discount_type: 'percentage',
      discount_value: 10,
    })
  ).id;
  for (const key of ['package', 'sparePackage']) {
    ids[key] = (
      await save('Package', {
        property_id,
        name: `${marker} ${key}`,
        price: 150,
      })
    ).id;
  }
}

async function seedBookings({
  save,
  marker,
  slug,
  propertyId: property_id,
  ids,
}: Scope) {
  const guest = async (key: string, id_number?: string) => {
    const email = `${slug}-${key.toLowerCase()}@example.com`;
    const row = await save('Guest', {
      property_id,
      first_name: `${marker} ${key}`,
      last_name: 'Guest',
      email,
      phone: '+27820000000',
      country: 'ZA',
      id_number,
      notes: `${marker} staff-only guest note`,
    });
    ids[key] = row.id;
    ids[`${key}Email`] = email;
    return { id: row.id, email };
  };
  const main = await guest('guest', `${marker}-id-guest`);
  const other = await guest('otherGuest', `${marker}-id-otherGuest`);
  const regular = await guest('regularGuest');
  await guest('erasableGuest');

  let start = 20;
  const booking = async (key: string, values: Record<string, unknown> = {}) => {
    const from = start;
    start += 3;
    const reference_number = `${marker.slice(-8)}${from}`.toUpperCase();
    const row = await save('Booking', {
      property_id,
      room_id: ids.room,
      guest_id: regular.id,
      reference_number,
      check_in: day(from),
      check_out: day(from + 2),
      nights: 2,
      nightly_rate: 1000,
      total_price: 2000,
      deposit_amount: 1000,
      status: 'confirmed',
      source: 'direct',
      internal_notes: `${marker} staff-only booking note`,
      ...values,
    });
    ids[key] = row.id;
    ids[`${key}Ref`] = reference_number;
    return row;
  };

  const stay = await booking('booking', { guest_id: main.id });
  const otherStay = await booking('otherBooking', { guest_id: other.id });
  for (const key of ['cancelBooking', 'editBooking', 'moneyBooking']) {
    await booking(key);
  }
  const moving = Date.parse(String((await booking('moveBooking')).check_in));
  for (const night of [0, 1]) {
    const date = new Date(moving + night * 86_400_000)
      .toISOString()
      .slice(0, 10);
    await save('RoomAvailability', {
      room_id: ids.spareRoom,
      date,
      status: 'available',
    });
  }
  await booking('arrivingBooking', {
    check_in: day(0),
    check_out: day(2),
    room_id: ids.spareRoom,
  });
  const past = { check_in: day(-9), check_out: day(-7), status: 'checked_out' };
  await booking('pastBooking', past);
  await booking('reviewedBooking', {
    ...past,
    check_in: day(-15),
    check_out: day(-13),
  });
  for (const key of ['group', 'cancelGroup']) {
    ids[key] = randomUUID();
    await booking(`${key}First`, { group_id: ids[key], group_index: 0 });
    await booking(`${key}Second`, { group_id: ids[key], group_index: 1 });
  }

  ids.bookingPackage = (
    await save('BookingPackage', {
      property_id,
      booking_id: ids.booking,
      package_id: ids.package,
      quantity: 1,
      unit_price: 150,
      total_price: 150,
      added_at_stage: 'booking',
    })
  ).id;
  await save('AbandonedBooking', {
    property_id,
    email: `${slug}-abandoned@example.com`,
    first_name: marker,
    check_in: day(40),
    check_out: day(42),
    room_type_id: ids.roomType,
    step_reached: 2,
    estimated_total: 2000,
  });
  const enquiry = async (key: string, status: string) => {
    ids[key] = (
      await save('Enquiry', {
        property_id,
        guest_name: `${marker} ${key}`,
        email: `${slug}-${key.toLowerCase()}@example.com`,
        channel: 'phone',
        message: `${marker} would like a quiet room`,
        room_type_id: ids.roomType,
        guest_count: 1,
        status,
      })
    ).id;
  };
  await enquiry('enquiry', 'quoted');
  await enquiry('newEnquiry', 'new');
  await enquiry('lostEnquiry', 'lost');
  ids.quote = (
    await save('EnquiryQuote', {
      property_id,
      enquiry_id: ids.enquiry,
      room_type_id: ids.roomType,
      check_in: day(240),
      check_out: day(242),
      nights: 2,
      guest_count: 1,
      suggested_total: 2000,
      total: 1900,
      deposit_amount: 950,
      note: `${marker} quote note`,
      expires_at: new Date(Date.now() + 5 * 86_400_000),
      token_hash: randomBytes(32).toString('hex'),
      token_encrypted: randomBytes(32).toString('hex'),
    })
  ).id;
  ids.review = (
    await save('Review', {
      property_id,
      booking_id: ids.reviewedBooking,
      guest_id: main.id,
      overall_rating: 4,
      comment: `${marker} review`,
      status: 'published',
    })
  ).id;
  await save('GuestConsent', {
    property_id,
    guest_id: main.id,
    consent_type: 'marketing_email',
    status: 'granted',
    purpose: `${marker} newsletter`,
  });
  return {
    stay: { row: stay, email: main.email },
    otherStay: { row: otherStay, email: other.email },
  };
}

async function seedMoney({
  save,
  marker,
  slug,
  propertyId: property_id,
  ids,
  ...who
}: Scope) {
  const { ownerId, managerId } = who;
  await save('PaymentSettings', {
    property_id,
    payfast_enabled: true,
    payfast_merchant_id: `${marker}-merchant`,
    payfast_merchant_key: `${marker}-key`,
    snapscan_enabled: true,
    eft_enabled: true,
    eft_bank_name: `${marker} Bank`,
    eft_account_number: '62000000000',
  });
  const payment = async (key: string, values: Record<string, unknown>) => {
    ids[key] = (
      await save('Payment', {
        property_id,
        booking_id: ids.booking,
        amount: 500,
        payment_type: 'deposit',
        provider: 'cash',
        status: 'completed',
        paid_at: new Date(),
        notes: `${marker} ${key}`,
        ...values,
      })
    ).id;
  };
  await payment('payment', {});
  await payment('pendingEft', {
    provider: 'eft',
    status: 'pending',
    paid_at: null,
  });

  const refund = async (key: string, status: string) => {
    ids[key] = (
      await save('Refund', {
        property_id,
        booking_id: ids.booking,
        original_payment_id: ids.payment,
        amount: 10,
        reason: 'overcharge',
        reason_details: `${marker} ${key}`,
        requested_by: managerId,
        status,
      })
    ).id;
  };
  await refund('refund', 'requested');
  await refund('refundToReject', 'requested');
  await refund('approvedRefund', 'approved');

  const invoice = async (
    key: string,
    booking_id: string,
    invoice_type: string,
  ) => {
    ids[`${key}Number`] = `INV-${marker}-${key}`;
    ids[key] = (
      await save('Invoice', {
        property_id,
        booking_id,
        invoice_number: ids[`${key}Number`],
        invoice_type,
        status: 'issued',
        issue_date: day(0),
        due_date: day(7),
        subtotal: 2000,
        total: 2000,
        line_items: [
          {
            description: `${marker} room`,
            quantity: 2,
            unit_price: 1000,
            total: 2000,
          },
        ],
        guest_details: { name: marker, email: `${slug}-guest@example.com` },
        property_details: { name: marker },
      })
    ).id;
  };
  await invoice('invoice', ids.booking, 'proforma');
  await invoice('spareInvoice', ids.otherBooking, 'tax_invoice');

  for (const key of ['folioItem', 'spareFolioItem']) {
    ids[key] = (
      await save('FolioItem', {
        property_id,
        booking_id: ids.booking,
        category: 'minibar',
        description: `${marker} ${key}`,
        amount: 40,
        quantity: 1,
        total: 40,
        posted_by: ownerId,
      })
    ).id;
  }
  await save('TourismLevySettings', {
    property_id,
    enabled: true,
    levy_name: `${marker} levy`,
  });
  await save('TourismLevyRecord', {
    property_id,
    booking_id: ids.booking,
    guest_id: ids.guest,
    levy_name: `${marker} levy`,
    levy_type: 'per_night',
    nights: 2,
    guest_count: 1,
    rate: 5,
    total_levy: 10,
    check_in: day(20),
    check_out: day(22),
  });
}

async function seedOperations({
  save,
  marker,
  slug,
  propertyId: property_id,
  ids,
  ownerId,
}: Scope) {
  for (const key of ['task', 'spareTask']) {
    ids[key] = (
      await save('HousekeepingTask', {
        property_id,
        room_id: ids.room,
        title: `${marker} ${key}`,
        task_type: 'maintenance',
        due_date: day(0),
        estimated_cost: 75,
      })
    ).id;
  }
  ids.alert = (
    await save('SmartAlert', {
      property_id,
      alert_type: 'low_occupancy',
      title: `${marker} alert`,
      message: `${marker} alert`,
    })
  ).id;
  ids.notification = (
    await save('Notification', {
      property_id,
      booking_id: ids.booking,
      channel: 'email',
      template: 'booking_confirmation',
      recipient_type: 'guest',
      recipient_email: `${slug}-guest@example.com`,
      subject: `${marker} confirmation`,
      body: `${marker} body`,
      status: 'failed',
    })
  ).id;
  ids.emailTemplate = (
    await save('EmailTemplate', {
      property_id,
      template_type: 'pre_arrival',
      subject: `${marker} subject`,
      body_html: `<p>${marker}</p>`,
    })
  ).id;
  await save('NotificationSettings', {
    property_id,
    wifi_password: `${marker}-wifi-secret`,
  });
  await save('DataRetentionSettings', {
    property_id,
    data_officer_email: `${slug}@example.com`,
  });
  await save('AlertSettings', { property_id });
  await save('AuditLog', {
    property_id,
    user_id: ownerId,
    action: 'updated',
    entity_type: 'property',
    entity_id: property_id,
    new_values: { name: marker },
  });
}

async function seedIntegrations({
  save,
  marker,
  propertyId: property_id,
  ids,
}: Scope) {
  ids.icalToken = randomBytes(24).toString('hex');
  const channel = async (key: string, values: Record<string, unknown>) => {
    ids[key] = (
      await save('Channel', {
        property_id,
        name: `${marker} ${key}`,
        status: 'active',
        ...values,
      })
    ).id;
  };
  await channel('channel', { type: 'ical', ical_export_token: ids.icalToken });
  await channel('spareChannel', { type: 'ical' });
  await channel('unmappedChannel', { type: 'ical' });
  await channel('channexChannel', {
    type: 'channex',
    channex_property_id: randomUUID(),
  });
  for (const key of ['mapping', 'spareMapping']) {
    ids[key] = (
      await save('ChannelMapping', {
        channel_id: ids.channel,
        room_type_id: key === 'mapping' ? ids.roomType : ids.spareRoomType,
        external_listing_id: `${marker}-${key}`,
      })
    ).id;
  }
  await save('ChannelMapping', {
    channel_id: ids.channexChannel,
    room_type_id: ids.roomType,
  });
  for (const channel_id of [ids.channel, ids.channexChannel]) {
    await save('SyncLog', {
      channel_id,
      direction: 'import',
      status: 'failed',
      error_message: `${marker} sync error`,
    });
  }

  ids.accounting = (
    await save('AccountingConnection', {
      property_id,
      provider_type: 'xero',
      status: 'active',
      organisation_name: `${marker} Pty`,
      settings: { sync_invoices: true, sync_payments: true },
    })
  ).id;
  await save('AccountingMapping', {
    connection_id: ids.accounting,
    entity_type: 'invoice',
    internal_id: ids.spareInvoice,
    provider_ref: `${marker}-xero-ref`,
  });
  await save('AccountingSyncLog', {
    connection_id: ids.accounting,
    direction: 'push',
    entity_type: 'invoice',
    internal_id: ids.spareInvoice,
    status: 'failed',
    error_message: `${marker} accounting error`,
  });
}
