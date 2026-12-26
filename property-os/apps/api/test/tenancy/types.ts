import type { Tenant } from '../support/tenant';

export interface Denial {
  status: number;
  message: string | RegExp;
}

/**
 * A valid request for one property-scoped route. The runner sends it with
 * tenant A's own records (it must succeed, which proves the body is valid),
 * then again with each record id swapped for tenant B's and for a random one.
 */
export interface RouteSpec {
  params?: (t: Tenant) => Record<string, string>;
  body?: (t: Tenant) => Record<string, unknown>;
  query?: (t: Tenant) => Record<string, string>;
  upload?: true;
  /** Accepted answer to the control request, when it cannot be a plain 2xx. */
  control?: Denial & { because: string };
  /** Expected answer when a path id is foreign. Default: 404. */
  denied?: Partial<Denial>;
  /**
   * Body or query ids. Default answer: 404. `value` picks the id to swap in.
   * `ignored`: the handler never reads the field, so the request still succeeds.
   */
  ids?: Record<
    string,
    Partial<Denial> & {
      value: (t: Tenant) => string;
      body?: (t: Tenant) => Record<string, unknown>;
      ignored?: true;
    }
  >;
}

export type Catalogue = Record<string, RouteSpec>;

export const roomTypeNotOwned = {
  value: (t: Tenant) => t.ids.roomType,
  status: 400,
  message: 'Room type does not belong to this property',
};
/** Query filters are ANDed with the property, so a foreign id just matches nothing. */
export const matchesNothing = (id: string) => ({
  value: (t: Tenant) => t.ids[id],
  status: 200,
});

export const roomNotOwned = {
  value: (t: Tenant) => t.ids.room,
  status: 400,
  message: 'Room does not belong to this property',
};
