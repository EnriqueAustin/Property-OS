import { NotificationsEventsListener } from './notifications-events.listener';
import { NotificationTemplate, RecipientType } from './entities/notification.entity';

describe('NotificationsEventsListener (B20, B22)', () => {
  let notifications: any, alerts: any, propertiesRepo: any, listener: NotificationsEventsListener;
  const payload = {
    propertyId: 'prop-1', email: 'guest@example.com', firstName: '<b>Ann</b>',
    checkIn: '2099-01-10', checkOut: '2099-01-12', estimatedTotal: 1200,
  };

  beforeEach(() => {
    notifications = {
      sendStandaloneEmail: jest.fn(),
      hasOptedOutOfMarketingEmail: jest.fn().mockResolvedValue(false),
    };
    alerts = { getSettings: jest.fn().mockResolvedValue({ email_alerts: true }), raiseAlert: jest.fn() };
    propertiesRepo = {
      findOne: jest.fn().mockResolvedValue({ id: 'prop-1', slug: 'sea-view', name: 'Sea View', email: 'owner@example.com' }),
    };
    const config = { get: jest.fn(() => 'https://app.example/') };
    listener = new NotificationsEventsListener(notifications, alerts, propertiesRepo, config as any);
  });

  it('sends a booking-less recovery email linking to the booking page', async () => {
    await listener.onAbandonedRecovery(payload);
    const [pid, template, rtype, to, subject, html] = notifications.sendStandaloneEmail.mock.calls[0];
    expect(pid).toBe('prop-1');
    expect(template).toBe(NotificationTemplate.ABANDONED_BOOKING_RECOVERY);
    expect(rtype).toBe(RecipientType.GUEST);
    expect(to).toBe('guest@example.com');
    expect(subject).toContain('Sea View');
    expect(html).toContain('https://app.example/book/sea-view');
    expect(html).not.toContain('<b>Ann</b>');
  });

  it('skips recovery mail when the guest withdrew marketing-email consent', async () => {
    notifications.hasOptedOutOfMarketingEmail.mockResolvedValue(true);
    await listener.onAbandonedRecovery(payload);
    expect(notifications.sendStandaloneEmail).not.toHaveBeenCalled();
  });

  it('skips recovery mail for an invalid email', async () => {
    await listener.onAbandonedRecovery({ ...payload, email: 'nope' });
    expect(notifications.sendStandaloneEmail).not.toHaveBeenCalled();
  });

  it('emails the owner about a new alert only when email_alerts is on', async () => {
    const e = { propertyId: 'prop-1', title: 'Low occupancy', message: 'm', severity: 'warning' };
    await listener.onAlertCreated(e);
    expect(notifications.sendStandaloneEmail).toHaveBeenCalledWith(
      'prop-1', NotificationTemplate.SMART_ALERT, RecipientType.OWNER, 'owner@example.com',
      'Alert: Low occupancy', expect.any(String),
    );
    notifications.sendStandaloneEmail.mockClear();
    alerts.getSettings.mockResolvedValue({ email_alerts: false });
    await listener.onAlertCreated(e);
    expect(notifications.sendStandaloneEmail).not.toHaveBeenCalled();
  });

  it('tells the owner when a late payment has no room to go to, even with alert emails off', async () => {
    alerts.getSettings.mockResolvedValue({ email_alerts: false });
    await listener.onPaymentUnplaced({
      propertyId: 'prop-1', bookingId: 'b1', referenceNumber: 'AB12-CD34', amount: 500, method: 'PayFast',
    });
    const [, , rtype, to, subject, html] = notifications.sendStandaloneEmail.mock.calls[0];
    expect([rtype, to]).toEqual([RecipientType.OWNER, 'owner@example.com']);
    expect(subject).toContain('AB12-CD34');
    expect(html).toContain('R 500.00');
    expect(alerts.raiseAlert).toHaveBeenCalledTimes(1);
  });
});
