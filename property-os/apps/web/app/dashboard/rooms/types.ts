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

const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api';
const UPLOADS_URL = API_BASE.replace('/api', '/uploads');

export { API_BASE };

export function photoUrl(photo: string): string {
  return photo.startsWith('http') ? photo : `${UPLOADS_URL}/${photo}`;
}
