import { day, Tenant } from '../support/tenant';
import { Catalogue, matchesNothing } from './types';

const P = '/api/properties/:propertyId';
const guest = {
  firstName: 'New',
  lastName: 'Guest',
  email: 'new.guest@example.com',
};
const stay = (from: number) => ({
  checkIn: day(from),
  checkOut: day(from + 2),
});

const createBody = (t: Tenant) => ({
  propertyId: t.propertyId,
  roomId: t.ids.room,
  ratePlanId: t.ids.ratePlan,
  packages: [{ packageId: t.ids.package, quantity: 1 }],
  guest,
  ...stay(120),
});

export const bookingRoutes: Catalogue = {
  [`POST ${P}/bookings/create`]: {
    body: createBody,
    ids: {
      propertyId: {
        value: (t) => t.propertyId,
        ignored: true,
        body: (t) => ({ ...createBody(t), ...stay(128) }),
      },
      roomId: { value: (t) => t.ids.room },
      roomIds: {
        value: (t) => t.ids.room,
        body: (t) => ({
          propertyId: t.propertyId,
          roomIds: [t.ids.room],
          guest,
          ...stay(124),
        }),
      },
      ratePlanId: {
        value: (t) => t.ids.ratePlan,
        ignored: true,
        body: (t) => ({ ...createBody(t), ...stay(132) }),
      },
      'packages.packageId': {
        value: (t) => t.ids.package,
        ignored: true,
        body: (t) => ({ ...createBody(t), ...stay(136) }),
      },
    },
  },
  [`GET ${P}/bookings/:bookingId`]: {
    params: (t) => ({ bookingId: t.ids.booking }),
  },
  [`PATCH ${P}/bookings/:bookingId`]: {
    params: (t) => ({ bookingId: t.ids.editBooking }),
    body: () => ({ internalNotes: 'changed' }),
  },
  [`PATCH ${P}/bookings/:bookingId/status`]: {
    params: (t) => ({ bookingId: t.ids.arrivingBooking }),
    body: () => ({ status: 'checked_in' }),
  },
  [`POST ${P}/bookings/:bookingId/cancel`]: {
    params: (t) => ({ bookingId: t.ids.cancelBooking }),
    body: () => ({ reason: 'plans changed' }),
  },
  [`GET ${P}/bookings/group/:groupId`]: {
    params: (t) => ({ groupId: t.ids.group }),
  },
  [`POST ${P}/bookings/group/:groupId/cancel`]: {
    params: (t) => ({ groupId: t.ids.cancelGroup }),
    body: () => ({ reason: 'plans changed' }),
  },

  [`GET ${P}/guests/:guestId`]: { params: (t) => ({ guestId: t.ids.guest }) },
  [`PATCH ${P}/guests/:guestId`]: {
    params: (t) => ({ guestId: t.ids.guest }),
    body: () => ({ notes: 'changed' }),
  },
  [`GET ${P}/guests/:guestId/id-number`]: {
    params: (t) => ({ guestId: t.ids.guest }),
  },
  [`GET ${P}/consents/guest/:guestId`]: {
    params: (t) => ({ guestId: t.ids.guest }),
  },

  [`GET ${P}/bookings/:bookingId/upsell-prompts`]: {
    params: (t) => ({ bookingId: t.ids.booking }),
  },
  [`GET ${P}/bookings/:bookingId/packages`]: {
    params: (t) => ({ bookingId: t.ids.booking }),
  },
  [`POST ${P}/bookings/:bookingId/packages`]: {
    params: (t) => ({ bookingId: t.ids.booking }),
    body: (t) => ({ packageId: t.ids.package, quantity: 1 }),
    ids: { packageId: { value: (t) => t.ids.package } },
  },
  [`DELETE ${P}/booking-packages/:bookingPackageId`]: {
    params: (t) => ({ bookingPackageId: t.ids.bookingPackage }),
  },

  [`GET ${P}/frontdesk/folio/:bookingId`]: {
    params: (t) => ({ bookingId: t.ids.booking }),
  },
  [`POST ${P}/frontdesk/folio`]: {
    body: (t) => ({
      bookingId: t.ids.booking,
      category: 'minibar',
      description: 'Water',
      amount: 20,
    }),
    ids: { bookingId: { value: (t) => t.ids.booking } },
  },
  [`DELETE ${P}/frontdesk/folio/:itemId`]: {
    params: (t) => ({ itemId: t.ids.folioItem }),
  },
  [`POST ${P}/frontdesk/folio/:itemId/void`]: {
    params: (t) => ({ itemId: t.ids.spareFolioItem }),
    body: () => ({ reason: 'charged twice' }),
  },
  [`POST ${P}/frontdesk/folio/:bookingId/post-room-charges`]: {
    params: (t) => ({ bookingId: t.ids.booking }),
  },
  [`POST ${P}/frontdesk/bookings/:bookingId/move`]: {
    params: (t) => ({ bookingId: t.ids.moveBooking }),
    body: (t) => ({ roomId: t.ids.spareRoom }),
    ids: { roomId: { value: (t) => t.ids.spareRoom } },
  },

  [`POST ${P}/housekeeping`]: {
    body: (t) => ({
      title: 'New task',
      task_type: 'maintenance',
      due_date: day(1),
      room_id: t.ids.room,
      booking_id: t.ids.booking,
    }),
    ids: {
      room_id: {
        value: (t) => t.ids.room,
        status: 400,
        message: 'Room does not belong to this property',
      },
      booking_id: {
        value: (t) => t.ids.booking,
        status: 400,
        message: 'Booking does not belong to this property',
      },
    },
  },
  [`GET ${P}/housekeeping`]: {
    query: (t) => ({ room_id: t.ids.room }),
    ids: { room_id: matchesNothing('room') },
  },
  [`PATCH ${P}/housekeeping/:taskId`]: {
    params: (t) => ({ taskId: t.ids.task }),
    body: () => ({ notes: 'changed' }),
  },
  [`DELETE ${P}/housekeeping/:taskId`]: {
    params: (t) => ({ taskId: t.ids.spareTask }),
  },

  [`POST ${P}/reviews`]: {
    body: (t) => ({ bookingId: t.ids.pastBooking, overallRating: 5 }),
    ids: { bookingId: { value: (t) => t.ids.pastBooking } },
  },
  [`PATCH ${P}/reviews/:reviewId/respond`]: {
    params: (t) => ({ reviewId: t.ids.review }),
    body: () => ({ response: 'Thank you' }),
  },
  [`PATCH ${P}/reviews/:reviewId/status`]: {
    params: (t) => ({ reviewId: t.ids.review }),
    body: () => ({ status: 'hidden' }),
  },
};
