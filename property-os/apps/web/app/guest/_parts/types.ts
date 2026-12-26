export interface OnlineCheckInInfo {
  completed: boolean;
  completedAt: string | null;
  expectedArrivalTime: string | null;
  vehicleRegistration: string | null;
  numVehicles: number | null;
  dietaryRequirements: string | null;
}

export interface PortalBooking {
  id: string;
  referenceNumber: string;
  status: string;
  holdExpiresAt: string | null;
  depositAmount: number;
  checkIn: string;
  checkOut: string;
  nights: number;
  guestCount: number;
  totalPrice: number;
  nightlyRate: number;
  currency: string;
  specialRequests: string | null;
  guest: { firstName: string; lastName: string; email: string; phone: string | null };
  room: { name: string; number: string };
  property: {
    name: string;
    slug?: string;
    address: string;
    city: string;
    phone: string;
    checkInTime: string;
    checkOutTime: string;
  };
  paymentSummary?: { totalPaid: number; balance: number; fullyPaid: boolean };
  onlineCheckIn: OnlineCheckInInfo;
  canCheckInOnline: boolean;
  canCancel: boolean;
  canModify?: boolean;
}

export interface BookingProps {
  booking: PortalBooking;
  token: string;
  onChange: (booking: PortalBooking) => void;
}
