export interface BoardStay {
  id: string;
  referenceNumber: string;
  guestName: string;
  guestPhone: string | null;
  room: string | null;
  roomId?: string;
  roomType: string | null;
  checkIn: string;
  checkOut: string;
  nights: number;
  guestCount: number;
  totalPrice: number;
  currency: string;
  status: string;
  expectedArrivalTime: string | null;
  onlineCheckInCompleted: boolean;
  specialRequests: string | null;
  balance: number;
  isOverdue?: boolean;
  overdueDays?: number;
}

export interface Board {
  date: string;
  arrivals: BoardStay[];
  departures: BoardStay[];
  overdueDepartures?: BoardStay[];
  inHouse: BoardStay[];
}

export interface BillLine {
  id: string;
  category: string;
  description: string;
  quantity: number;
  total: number;
  is_credit: boolean;
  created_at: string;
  voided_at?: string | null;
  void_reason?: string | null;
}

export interface Bill {
  items: BillLine[];
  summary: { totalCharges: number; totalCredits: number; balance: number };
}

export const LINE_TYPES = [
  ['minibar', 'Minibar'],
  ['restaurant', 'Restaurant'],
  ['laundry', 'Laundry'],
  ['parking', 'Parking'],
  ['damage', 'Damage'],
  ['late_checkout', 'Late check-out'],
  ['other', 'Other charge'],
  ['payment', 'Payment received'],
  ['deposit', 'Deposit received'],
  ['discount', 'Discount'],
] as const;

export const isMoneyIn = (category: string) => ['payment', 'deposit', 'refund'].includes(category);
