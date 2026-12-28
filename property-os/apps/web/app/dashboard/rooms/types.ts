export interface Amenity {
  amenity: string;
  icon?: string;
}

export interface Room {
  id: string;
  name: string;
  floor: string | null;
  notes?: string | null;
  is_active: boolean;
  room_type_id: string;
  sort_order?: number;
  photos: string[];
}

export interface RoomType {
  id: string;
  name: string;
  description: string | null;
  base_price: number;
  max_occupancy: number;
  bed_type: string | null;
  size_sqm?: number | null;
  sort_order?: number;
  is_active: boolean;
  photos: string[];
  amenities: Amenity[];
}

export { API_URL as API_BASE, photoUrl } from '../../lib/api-url';
