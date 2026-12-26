import { Catalogue } from './types';

const P = '/api/properties/:propertyId';
const channel = {
  params: (t: { ids: Record<string, string> }) => ({
    channelId: t.ids.channel,
  }),
};
const channex = {
  params: (t: { ids: Record<string, string> }) => ({
    channelId: t.ids.channexChannel,
  }),
};

export const operationsRoutes: Catalogue = {
  [`PATCH ${P}`]: { body: () => ({ description: 'changed' }) },
  [`PATCH ${P}/settings/booking`]: { body: () => ({}) },
  [`PATCH ${P}/settings/notifications`]: {
    body: () => ({ email_cancellation: true }),
  },
  [`PATCH ${P}/alerts/settings`]: { body: () => ({ enabled: true }) },
  [`PATCH ${P}/data-retention`]: {
    body: () => ({ guestDataRetentionDays: 400 }),
  },
  [`POST ${P}/alerts/scan`]: {},
  [`PATCH ${P}/alerts/:alertId`]: {
    params: (t) => ({ alertId: t.ids.alert }),
    body: () => ({ status: 'acknowledged' }),
  },
  [`GET ${P}/bookings/:bookingId/notifications`]: {
    params: (t) => ({ bookingId: t.ids.booking }),
  },
  [`POST ${P}/notifications/:notificationId/resend`]: {
    params: (t) => ({ notificationId: t.ids.notification }),
  },
  [`PUT ${P}/email-templates/:templateType`]: {
    params: () => ({ templateType: 'booking_confirmation' }),
    body: () => ({ subject: 'Hi', bodyHtml: '<p>Hi</p>' }),
  },
  [`DELETE ${P}/email-templates/:templateId`]: {
    params: (t) => ({ templateId: t.ids.emailTemplate }),
  },

  [`POST ${P}/staff`]: {
    body: (t) => ({
      email: `invited-${t.slug}@example.com`,
      first_name: 'New',
      last_name: 'Member',
      role: 'staff',
    }),
  },
  [`POST ${P}/staff/:membershipId/resend-invite`]: {
    params: (t) => ({ membershipId: t.ids.pendingMembership }),
  },
  [`PATCH ${P}/staff/:membershipId/role`]: {
    params: (t) => ({ membershipId: t.ids.spareMembership }),
    body: () => ({ role: 'housekeeping' }),
  },
  [`PATCH ${P}/staff/:membershipId/permissions`]: {
    params: (t) => ({ membershipId: t.ids.spareMembership }),
    body: () => ({ permissions: ['bookings:view'] }),
  },
  [`PATCH ${P}/staff/:membershipId/toggle-active`]: {
    params: (t) => ({ membershipId: t.ids.spareMembership }),
  },
  [`DELETE ${P}/staff/:membershipId`]: {
    params: (t) => ({ membershipId: t.ids.spareMembership }),
  },

  [`POST ${P}/channels`]: {
    body: () => ({ type: 'ical', name: 'New channel' }),
  },
  [`GET ${P}/channels/:channelId`]: channel,
  [`PATCH ${P}/channels/:channelId`]: {
    ...channel,
    body: () => ({ name: 'changed' }),
  },
  [`DELETE ${P}/channels/:channelId`]: {
    params: (t) => ({ channelId: t.ids.spareChannel }),
  },
  [`GET ${P}/channels/:channelId/ical-export-token`]: channel,
  [`GET ${P}/channels/:channelId/logs`]: channel,
  [`GET ${P}/channels/:channelId/test`]: channel,
  [`POST ${P}/channels/:channelId/sync`]: {
    ...channel,
    control: {
      status: 400,
      message: 'No iCal import URL configured',
      because: 'no network',
    },
  },
  [`POST ${P}/channels/:channelId/mappings`]: {
    params: (t) => ({ channelId: t.ids.unmappedChannel }),
    body: (t) => ({ roomTypeId: t.ids.roomType, externalListingId: 'listing' }),
    ids: { roomTypeId: { value: (t) => t.ids.roomType } },
  },
  [`PATCH ${P}/channels/:channelId/mappings/:mappingId`]: {
    params: (t) => ({ channelId: t.ids.channel, mappingId: t.ids.mapping }),
    body: () => ({ externalListingId: 'changed' }),
  },
  [`DELETE ${P}/channels/:channelId/mappings/:mappingId`]: {
    params: (t) => ({
      channelId: t.ids.channel,
      mappingId: t.ids.spareMapping,
    }),
  },
  [`GET ${P}/channels/:channelId/channex/logs`]: channex,
  [`POST ${P}/channels/:channelId/channex/provision-property`]: {
    ...channex,
    body: () => ({}),
  },
  [`POST ${P}/channels/:channelId/channex/provision-mappings`]: channex,
  [`POST ${P}/channels/:channelId/channex/full-sync`]: channex,
  [`POST ${P}/channels/:channelId/channex/poll`]: channex,
};
