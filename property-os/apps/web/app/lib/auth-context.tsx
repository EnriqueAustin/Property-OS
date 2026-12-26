'use client';

import { createContext, useContext, useState, useEffect, useCallback, type ReactNode } from 'react';
import { api, ApiError } from './api';

interface User {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  emailVerified?: boolean;
  platformRole?: string | null;
  twoFactorEnabled?: boolean;
}

interface Property {
  id: string;
  name: string;
  slug: string;
}

export interface LoginResult {
  twoFactorRequired: boolean;
  challengeToken?: string;
}

interface AuthContextType {
  user: User | null;
  property: Property | null;
  properties: Property[];
  loading: boolean;
  login: (email: string, password: string) => Promise<LoginResult>;
  verifyTwoFactor: (challengeToken: string, code: string) => Promise<void>;
  register: (data: {
    email: string;
    password: string;
    firstName: string;
    lastName: string;
    acceptTerms?: boolean;
    plan?: string;
  }) => Promise<void>;
  logout: () => void;
  selectProperty: (p: Property) => void;
  refreshProperties: () => Promise<Property[]>;
  refreshUser: () => Promise<void>;
  /** Role and effective permissions for the active property. */
  role: string | null;
  permissions: string[];
  permissionsLoading: boolean;
  /** Set when the account couldn't be loaded for a reason other than being signed out. */
  loadError: string | null;
  can: (permission: string) => boolean;
}

const AuthContext = createContext<AuthContextType | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [properties, setProperties] = useState<Property[]>([]);
  const [property, setProperty] = useState<Property | null>(null);
  const [loading, setLoading] = useState(true);
  const [role, setRole] = useState<string | null>(null);
  const [permissions, setPermissions] = useState<string[]>([]);
  const [permissionsLoading, setPermissionsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadProperties = useCallback(async (): Promise<Property[]> => {
    const res = await api.get<Property[] | { data: Property[] }>('/properties');
    const list = Array.isArray(res) ? res : (res.data || []);
    setProperties(list);
    const saved = typeof window !== 'undefined' ? localStorage.getItem('pos_property_id') : null;
    const match = list.find((p: Property) => p.id === saved) || list[0] || null;
    setProperty(match);
    return list;
  }, []);

  const loadUser = useCallback(async (): Promise<User> => {
    try {
      const u = await api.get<{
        id: string;
        email: string;
        first_name: string;
        last_name: string;
        email_verified?: boolean;
        platform_role?: string | null;
        two_factor_enabled?: boolean;
      }>('/auth/me');
      return {
        id: u.id,
        email: u.email,
        firstName: u.first_name,
        lastName: u.last_name,
        emailVerified: u.email_verified,
        platformRole: u.platform_role ?? null,
        twoFactorEnabled: u.two_factor_enabled,
      };
    } catch (error) {
      if (!(error instanceof Error) || !error.message.includes('Cannot GET /api/auth/me')) {
        throw error;
      }

      const legacy = await api.get<{ userId: string; email: string }>('/auth/profile');
      return { id: legacy.userId, email: legacy.email, firstName: '', lastName: '' };
    }
  }, []);

  const refreshUser = useCallback(async () => {
    const u = await loadUser();
    setUser(u);
  }, [loadUser]);

  useEffect(() => {
    // The access token is an httpOnly cookie, so we can't read it. We only call
    // /auth/me when a prior session flag exists, to avoid pinging it for
    // anonymous visitors on public/marketing pages.
    const hasSession = api.getToken();
    if (!hasSession) {
      setLoading(false);
      return;
    }
    loadUser()
      .then((u) => {
        setUser(u);
        return loadProperties();
      })
      .catch((e: unknown) => {
        // Only a real 401 ends the session; a rate limit or dropped connection must not.
        if (e instanceof ApiError && e.status === 401) api.setToken(null);
        else setLoadError(e instanceof Error ? e.message : 'Something went wrong loading your account.');
      })
      .finally(() => setLoading(false));
  }, [loadProperties, loadUser]);

  // Load effective permissions whenever the active property changes.
  const propertyId = property?.id;
  useEffect(() => {
    if (!propertyId) {
      setRole(null);
      setPermissions([]);
      setPermissionsLoading(false);
      return;
    }
    let cancelled = false;
    setPermissionsLoading(true);
    api
      .get<{ role: string; permissions: string[] }>(`/properties/${propertyId}/my-permissions`)
      .then((res) => {
        if (cancelled) return;
        setRole(res.role);
        setPermissions(res.permissions || []);
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setRole(null);
        setPermissions([]);
        setLoadError(e instanceof Error ? e.message : 'Something went wrong loading your account.');
      })
      .finally(() => {
        if (!cancelled) setPermissionsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [propertyId]);

  const can = useCallback(
    (permission: string) => role === 'owner' || permissions.includes(permission),
    [role, permissions],
  );

  const finishAuthentication = useCallback(async () => {
    // Cookies are already set by the API; mark the client session flag.
    api.setToken('cookie');
    const u = await loadUser();
    setUser(u);
    await loadProperties();
  }, [loadProperties, loadUser]);

  const login = async (email: string, password: string): Promise<LoginResult> => {
    const res = await api.post<{ twoFactorRequired?: boolean; challengeToken?: string }>(
      '/auth/login',
      { email, password },
    );
    if (res?.twoFactorRequired) {
      return { twoFactorRequired: true, challengeToken: res.challengeToken };
    }
    await finishAuthentication();
    return { twoFactorRequired: false };
  };

  const verifyTwoFactor = async (challengeToken: string, code: string) => {
    await api.post('/auth/2fa/verify', { challengeToken, code });
    await finishAuthentication();
  };

  const register = async (data: {
    email: string;
    password: string;
    firstName: string;
    lastName: string;
    acceptTerms?: boolean;
    plan?: string;
  }) => {
    await api.post('/auth/register', {
      email: data.email,
      password: data.password,
      first_name: data.firstName,
      last_name: data.lastName,
      acceptTerms: data.acceptTerms ?? true,
      plan: data.plan,
    });
    await finishAuthentication();
  };

  const logout = () => {
    // Revoke the session server-side; clears the local session flag regardless.
    void api.logout();
    setUser(null);
    setProperties([]);
    setProperty(null);
  };

  const selectProperty = (p: Property) => {
    setProperty(p);
    localStorage.setItem('pos_property_id', p.id);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        property,
        properties,
        loading,
        login,
        verifyTwoFactor,
        register,
        logout,
        selectProperty,
        refreshProperties: loadProperties,
        refreshUser,
        role,
        permissions,
        permissionsLoading,
        loadError,
        can,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
