import { day } from '../support/tenant';
import {
  Catalogue,
  matchesNothing,
  roomNotOwned,
  roomTypeNotOwned,
} from './types';

const P = '/api/properties/:propertyId';

export const inventoryRoutes: Catalogue = {
  [`POST ${P}/room-types`]: {
    body: () => ({ name: 'New type', base_price: 900 }),
  },
  [`PATCH ${P}/room-types/:roomTypeId`]: {
    params: (t) => ({ roomTypeId: t.ids.roomType }),
    body: () => ({ description: 'changed' }),
  },
  [`DELETE ${P}/room-types/:roomTypeId`]: {
    params: (t) => ({ roomTypeId: t.ids.spareRoomType }),
  },
  [`POST ${P}/rooms`]: {
    body: (t) => ({ name: 'New room', room_type_id: t.ids.roomType }),
    ids: { room_type_id: roomTypeNotOwned },
  },
  [`PATCH ${P}/rooms/:roomId`]: {
    params: (t) => ({ roomId: t.ids.room }),
    body: (t) => ({ notes: 'changed', room_type_id: t.ids.roomType }),
    ids: { room_type_id: roomTypeNotOwned },
  },
  [`DELETE ${P}/rooms/:roomId`]: {
    params: (t) => ({ roomId: t.ids.closedRoom }),
  },

  [`GET ${P}/availability`]: {
    query: (t) => ({
      startDate: day(1),
      endDate: day(5),
      roomTypeId: t.ids.roomType,
    }),
    ids: { roomTypeId: matchesNothing('roomType') },
  },
  [`POST ${P}/availability/block`]: {
    body: (t) => ({
      room_id: t.ids.room,
      start_date: day(210),
      end_date: day(211),
    }),
    ids: { room_id: roomNotOwned },
  },
  [`POST ${P}/availability/unblock`]: {
    body: (t) => ({
      room_id: t.ids.room,
      start_date: day(210),
      end_date: day(211),
    }),
    ids: { room_id: roomNotOwned },
  },
  [`POST ${P}/availability/bulk-update`]: {
    body: (t) => ({
      room_ids: [t.ids.room],
      start_date: day(220),
      end_date: day(221),
      status: 'blocked',
    }),
    ids: { room_ids: roomNotOwned },
  },

  [`POST ${P}/rate-periods`]: {
    body: (t) => ({
      name: 'New season',
      room_type_id: t.ids.roomType,
      start_date: day(320),
      end_date: day(330),
      price_modifier: 5,
    }),
    ids: { room_type_id: roomTypeNotOwned },
  },
  [`PATCH ${P}/rate-periods/:ratePeriodId`]: {
    params: (t) => ({ ratePeriodId: t.ids.ratePeriod }),
    body: (t) => ({
      name: 'changed',
      price_modifier: 10,
      room_type_id: t.ids.roomType,
    }),
    ids: { room_type_id: roomTypeNotOwned },
  },
  [`DELETE ${P}/rate-periods/:ratePeriodId`]: {
    params: (t) => ({ ratePeriodId: t.ids.ratePeriod }),
  },

  [`GET ${P}/rate-plans`]: {
    query: (t) => ({ roomTypeId: t.ids.roomType }),
    ids: { roomTypeId: matchesNothing('roomType') },
  },
  [`POST ${P}/rate-plans`]: {
    body: (t) => ({ name: 'New plan', room_type_id: t.ids.roomType }),
    ids: { room_type_id: roomTypeNotOwned },
  },
  [`GET ${P}/rate-plans/:ratePlanId`]: {
    params: (t) => ({ ratePlanId: t.ids.ratePlan }),
  },
  [`PATCH ${P}/rate-plans/:ratePlanId`]: {
    params: (t) => ({ ratePlanId: t.ids.ratePlan }),
    body: (t) => ({ description: 'changed', room_type_id: t.ids.roomType }),
    ids: { room_type_id: roomTypeNotOwned },
  },
  [`DELETE ${P}/rate-plans/:ratePlanId`]: {
    params: (t) => ({ ratePlanId: t.ids.spareRatePlan }),
  },

  [`POST ${P}/pricing-rules`]: {
    body: (t) => ({
      name: 'New rule',
      rule_type: 'weekend',
      modifier_percent: 5,
      room_type_id: t.ids.roomType,
    }),
    ids: { room_type_id: roomTypeNotOwned },
  },
  [`PATCH ${P}/pricing-rules/:ruleId`]: {
    params: (t) => ({ ruleId: t.ids.pricingRule }),
    body: (t) => ({ name: 'changed', room_type_id: t.ids.roomType }),
    ids: { room_type_id: roomTypeNotOwned },
  },
  [`DELETE ${P}/pricing-rules/:ruleId`]: {
    params: (t) => ({ ruleId: t.ids.pricingRule }),
  },
  [`POST ${P}/promo-codes`]: {
    body: () => ({
      code: 'FRESH5',
      discountType: 'percentage',
      discountValue: 5,
    }),
  },
  [`GET ${P}/promo-codes/:promoId`]: {
    params: (t) => ({ promoId: t.ids.promo }),
  },
  [`PATCH ${P}/promo-codes/:promoId`]: {
    params: (t) => ({ promoId: t.ids.promo }),
    body: () => ({ description: 'changed' }),
  },
  [`DELETE ${P}/promo-codes/:promoId`]: {
    params: (t) => ({ promoId: t.ids.promo }),
  },

  [`POST ${P}/packages`]: { body: () => ({ name: 'New package', price: 100 }) },
  [`GET ${P}/packages/:packageId`]: {
    params: (t) => ({ packageId: t.ids.package }),
  },
  [`PATCH ${P}/packages/:packageId`]: {
    params: (t) => ({ packageId: t.ids.package }),
    body: () => ({ description: 'changed' }),
  },
  [`DELETE ${P}/packages/:packageId`]: {
    params: (t) => ({ packageId: t.ids.sparePackage }),
  },

  [`POST ${P}/photos`]: { upload: true },
  [`DELETE ${P}/photos/:filename`]: {
    params: (t) => ({ filename: t.ids.propertyPhoto }),
  },
  [`POST ${P}/room-types/:rtId/photos`]: {
    params: (t) => ({ rtId: t.ids.roomType }),
    upload: true,
  },
  [`DELETE ${P}/room-types/:rtId/photos/:filename`]: {
    params: (t) => ({ rtId: t.ids.roomType, filename: t.ids.roomTypePhoto }),
  },
  [`POST ${P}/rooms/:roomId/photos`]: {
    params: (t) => ({ roomId: t.ids.room }),
    upload: true,
  },
  [`DELETE ${P}/rooms/:roomId/photos/:filename`]: {
    params: (t) => ({ roomId: t.ids.room, filename: t.ids.roomPhoto }),
  },
};
