'use client';

import { api } from '../../lib/api';

export interface AdminMe {
  id: string;
  email: string;
  first_name?: string;
  last_name?: string;
  platform_role?: string | null;
}

export interface TenantRow {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  createdAt: string;
  lastLoginAt: string | null;
  suspendedAt: string | null;
  propertiesCount: number;
  roomsCount: number;
  plan: string | null;
  status: string | null;
}

export interface TenantDetail {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  createdAt: string;
  lastLoginAt: string | null;
  suspendedAt: string | null;
  platformRole: string | null;
  properties: {
    id: string;
    name: string;
    city: string | null;
    isActive: boolean;
    createdAt: string;
    roomsCount: number;
    bookingsCount: number;
  }[];
  subscription: {
    plan: string;
    status: string;
    trialEndsAt: string | null;
    currentPeriodEnd: string | null;
    amountCents: number;
    createdAt: string;
  } | null;
}

export interface AdminMetrics {
  mrrCents: number;
  mrr: number;
  subscriptionsByStatus: Record<string, number>;
  trialsEndingIn7Days: number;
  churnLast30Days: number;
  newTenantsPerWeek: { week: string; count: number }[];
  totals: { properties: number; rooms: number; bookings: number };
}

export const adminApi = {
  me: () => api.get<AdminMe>('/auth/me'),
  metrics: () => api.get<AdminMetrics>('/admin/metrics'),
  tenants: (params: { page?: number; limit?: number; search?: string }) => {
    const qs = new URLSearchParams();
    if (params.page) qs.set('page', String(params.page));
    if (params.limit) qs.set('limit', String(params.limit));
    if (params.search) qs.set('search', params.search);
    const q = qs.toString();
    return api.get<{ data: TenantRow[]; meta: { total: number; totalPages: number; page: number } }>(
      `/admin/tenants${q ? `?${q}` : ''}`,
    );
  },
  tenant: (userId: string) => api.get<TenantDetail>(`/admin/tenants/${userId}`),
  suspend: (userId: string, reason: string) =>
    api.post(`/admin/tenants/${userId}/suspend`, { reason }),
  unsuspend: (userId: string, reason: string) =>
    api.post(`/admin/tenants/${userId}/unsuspend`, { reason }),
  impersonate: (userId: string, reason: string) =>
    api.post<{ accessToken: string; expiresIn: number; impersonating: { id: string; email: string } }>(
      `/admin/impersonate/${userId}`,
      { reason },
    ),
};
