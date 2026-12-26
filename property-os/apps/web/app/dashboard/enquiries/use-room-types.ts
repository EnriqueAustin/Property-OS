'use client';

import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { errorText } from './types';
import type { RoomTypeRef } from './types';

interface RoomTypeRow extends RoomTypeRef {
  is_active?: boolean;
  max_occupancy?: number;
}

export function useRoomTypes(propertyId: string | undefined) {
  const [roomTypes, setRoomTypes] = useState<RoomTypeRow[] | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!propertyId) return;
    let live = true;
    api
      .get<RoomTypeRow[]>(`/properties/${propertyId}/room-types`)
      .then((rows) => live && setRoomTypes((Array.isArray(rows) ? rows : []).filter((r) => r.is_active !== false)))
      .catch((err) => live && setError(errorText(err, "Room types didn't load.")));
    return () => {
      live = false;
    };
  }, [propertyId]);

  return { roomTypes, error };
}
