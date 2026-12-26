export interface RoomType {
  id: string;
  name: string;
}

export interface PropertyInfo {
  name: string;
  description: string;
  coverImage: string | null;
  photos: string[];
  location: string;
  checkInTime: string;
  checkOutTime: string;
  bookingMode: 'hotel' | 'guesthouse';
  depositRequired: boolean;
  depositPercentage: number;
  cancellationPolicy: string | null;
  currency: string;
  maxOccupancyLimit: number;
  roomTypes: RoomType[];
}

export interface IndividualRoom {
  id: string;
  name: string;
  floor: string | null;
  photos: string[];
}

export interface AvailableRoom {
  roomTypeId: string;
  roomTypeName: string;
  description: string;
  amenities: string[];
  photos: string[];
  nightlyRate: number;
  totalPrice: number;
  availableCount: number;
  maxOccupancy: number;
  rooms: IndividualRoom[];
}

export interface Availability {
  checkIn: string;
  checkOut: string;
  nights: number;
  availableRooms: AvailableRoom[];
  levy?: { name: string; fixed: number; percent: number } | null;
}

export interface RatePlan {
  id: string;
  name: string;
  description: string | null;
  priceModifierPercent: number;
  cancellationPolicy: string;
  freeCancellationDays: number;
  includesBreakfast: boolean;
  includesParking: boolean;
  includesWifi: boolean;
  inclusions: string[];
}

export interface Extra {
  id: string;
  name: string;
  description: string | null;
  price: number;
  pricing_type: string;
  category: string | null;
}

export type Step = 'dates' | 'rooms' | 'details' | 'extras' | 'review' | 'done';

export interface Stay {
  checkIn: string;
  checkOut: string;
  adults: number;
  children: number;
}

export interface Choice {
  room: AvailableRoom;
  individual: IndividualRoom | null;
  plan: RatePlan | null;
}

export interface GuestForm {
  firstName: string;
  lastName: string;
  email: string;
  emailConfirm: string;
  phone: string;
  arrivalTime: string;
  idNumber: string;
  specialRequests: string;
}

export interface Promo {
  code: string;
  discount: { type: string; value: number } | null;
  message: string;
  valid: boolean | null;
}

export interface BookingResult {
  id: string;
  reference_number: string;
  status: string;
  check_in: string;
  check_out: string;
  total_price: number | string;
  holdExpiresAt: string | null;
  depositRequired: boolean;
  depositAmount: number;
  discountAmount: number;
  tourismLevy: number;
  tourismLevyIncluded: boolean;
  grandTotal: number;
  /** Present when the booking route returns a payment session, as the quote route does. */
  guestSession?: { token: string } | null;
}
