import { day, Tenant } from '../support/tenant';
import { Catalogue, matchesNothing } from './types';

const P = '/api/properties/:propertyId';
const one = { params: (t: Tenant) => ({ enquiryId: t.ids.enquiry }) };
const quote = (t: Tenant) => ({
  roomTypeId: t.ids.roomType,
  ratePlanId: t.ids.ratePlan,
  checkIn: day(230),
  checkOut: day(232),
  guestCount: 1,
});
const foreignType = (message: string) => ({
  value: matchesNothing('roomType').value,
  status: 400,
  message,
});
const quoteIds = {
  roomTypeId: {
    value: matchesNothing('roomType').value,
    status: 404,
    message: 'Room type not found',
  },
  ratePlanId: {
    value: matchesNothing('ratePlan').value,
    status: 400,
    message: 'That rate plan does not apply to this room type',
  },
};
const UNKNOWN_TYPE = /room type/i;

export const enquiryRoutes: Catalogue = {
  [`POST ${P}/enquiries`]: {
    body: (t) => ({
      guestName: 'Caller',
      channel: 'phone',
      roomTypeId: t.ids.roomType,
    }),
    ids: { roomTypeId: foreignType(UNKNOWN_TYPE.source) },
  },
  [`GET ${P}/enquiries/:enquiryId`]: one,
  [`PATCH ${P}/enquiries/:enquiryId`]: {
    ...one,
    body: (t) => ({ message: 'changed', roomTypeId: t.ids.roomType }),
    ids: { roomTypeId: foreignType(UNKNOWN_TYPE.source) },
  },
  [`POST ${P}/enquiries/quote-preview`]: { body: quote, ids: quoteIds },
  [`POST ${P}/enquiries/:enquiryId/quotes`]: {
    ...one,
    body: (t) => ({ ...quote(t), sendEmail: false }),
    ids: quoteIds,
  },
  [`POST ${P}/enquiries/:enquiryId/lost`]: {
    ...one,
    body: () => ({ reason: 'Chose another' }),
  },
  [`POST ${P}/enquiries/:enquiryId/reopen`]: {
    params: (t) => ({ enquiryId: t.ids.lostEnquiry }),
  },
};
