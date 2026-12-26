/**
 * Maps dashboard routes to the permission the page's main endpoints require
 * (mirrors @RequirePermission in the API). Longest matching prefix wins.
 * Routes not listed (dashboard home, security, portfolio, ...) are open to
 * any member of the property.
 */
export const ROUTE_PERMISSIONS: Record<string, string> = {
  '/dashboard/calendar': 'bookings:view',
  '/dashboard/frontdesk': 'frontdesk:view',
  '/dashboard/bookings': 'bookings:view',
  '/dashboard/bookings/import': 'payments:manage',
  '/dashboard/enquiries': 'bookings:manage',
  '/dashboard/abandoned-bookings': 'bookings:manage',
  '/dashboard/rooms': 'inventory:view',
  '/dashboard/availability': 'inventory:view',
  '/dashboard/guests': 'guests:view',
  '/dashboard/payments': 'payments:view',
  '/dashboard/refunds': 'payments:view',
  '/dashboard/invoices': 'payments:view',
  '/dashboard/financial': 'payments:view',
  '/dashboard/channels': 'channels:view',
  '/dashboard/rate-parity': 'channels:view',
  '/dashboard/pricing': 'pricing:view',
  '/dashboard/promo-codes': 'pricing:view',
  '/dashboard/rate-plans': 'inventory:view',
  '/dashboard/packages': 'inventory:view',
  '/dashboard/housekeeping': 'housekeeping:view',
  '/dashboard/alerts': 'notifications:view',
  '/dashboard/reviews': 'bookings:view',
  '/dashboard/staff': 'staff:view',
  '/dashboard/audit-log': 'audit:view',
  '/dashboard/reports': 'reports:view',
  '/dashboard/notifications': 'notifications:view',
  '/dashboard/tourism-levy': 'reports:view',
  '/dashboard/accounting': 'accounting:view',
  '/dashboard/privacy': 'settings:view',
  '/dashboard/data-export': 'data:export',
  '/dashboard/billing': 'settings:manage',
  '/dashboard/settings': 'settings:view',
};

export function requiredPermissionFor(pathname: string): string | null {
  let best: string | null = null;
  for (const route of Object.keys(ROUTE_PERMISSIONS)) {
    if (pathname === route || pathname.startsWith(route + '/')) {
      if (!best || route.length > best.length) best = route;
    }
  }
  return best ? (ROUTE_PERMISSIONS[best] ?? null) : null;
}
