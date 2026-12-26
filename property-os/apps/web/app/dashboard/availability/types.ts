export interface AvailabilityRoom {
  id: string;
  name: string;
  room_type: { id: string; name: string } | null;
  days: { date: string; status: string; price: number }[];
}

export interface BulkResult {
  updated: number;
  skipped_count: number;
}
