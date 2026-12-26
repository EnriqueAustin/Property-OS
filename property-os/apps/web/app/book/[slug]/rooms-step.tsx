'use client';

import { useState } from 'react';
import { Button, EmptyState, Panel } from '../../components/ui';
import { addDays } from '../../lib/dates';
import { formatCurrency, formatDate } from '../../lib/format';
import { RoomCard } from './room-card';
import { plural } from './pricing';
import type { Availability, AvailableRoom, IndividualRoom, PropertyInfo, RatePlan, Stay } from './types';

interface RoomsStepProps {
  property: PropertyInfo;
  availability: Availability;
  ratePlans: Record<string, RatePlan[]>;
  stay: Stay;
  onChoose: (room: AvailableRoom, individual: IndividualRoom | null, plan: RatePlan | null) => void;
  onChangeStay: (next: Partial<Stay>) => void;
  onChangeDates: () => void;
  onAsk: () => void;
}

export function RoomsStep({ property, availability, ratePlans, stay, onChoose, onChangeStay, onChangeDates, onAsk }: RoomsStepProps) {
  const [browsing, setBrowsing] = useState<string | null>(null);
  const { nights, availableRooms } = availability;
  const guesthouse = property.bookingMode === 'guesthouse';
  const guests = stay.adults + stay.children;

  const tryNextDay = () => {
    const checkIn = addDays(stay.checkIn, 1);
    onChangeStay({ checkIn, checkOut: addDays(checkIn, nights || 1) });
    onChangeDates();
  };

  const tryOneNight = () => {
    onChangeStay({ checkOut: addDays(stay.checkIn, 1) });
    onChangeDates();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-lg border border-border bg-surface px-4 py-3 text-sm">
        <p>
          <span className="font-medium">
            {formatDate(availability.checkIn)} to {formatDate(availability.checkOut)}
          </span>
          <span className="text-muted">
            {' '}
            · {plural(nights, 'night')} · {plural(guests, 'guest')}
          </span>
        </p>
        <Button variant="quiet" size="sm" onClick={onChangeDates}>
          Change dates
        </Button>
      </div>

      {availableRooms.length === 0 ? (
        <Panel>
          <EmptyState
            title="No rooms are free for these dates"
            action={
              <div className="flex flex-col gap-2">
                <Button variant="secondary" onClick={tryNextDay}>
                  Try one day later
                </Button>
                {nights > 1 && (
                  <Button variant="secondary" onClick={tryOneNight}>
                    Try 1 night only
                  </Button>
                )}
                <Button variant="secondary" onClick={onChangeDates}>
                  Pick other dates
                </Button>
                <Button onClick={onAsk}>Ask a question</Button>
              </div>
            }
          >
            You can try other dates, or ask {property.name} if they can help.
          </EmptyState>
        </Panel>
      ) : guesthouse ? (
        availableRooms.flatMap((type) =>
          (type.rooms ?? []).map((individual) => (
            <RoomCard
              key={individual.id}
              name={individual.name}
              subtitle={type.roomTypeName}
              description={type.description}
              floor={individual.floor}
              photos={individual.photos.length > 0 ? individual.photos : type.photos}
              maxOccupancy={type.maxOccupancy}
              amenities={type.amenities}
              nightlyRate={type.nightlyRate}
              totalPrice={type.totalPrice}
              nights={nights}
              currency={property.currency}
              plans={ratePlans[type.roomTypeId] ?? []}
              onChoose={(plan) => onChoose(type, individual, plan)}
            />
          )),
        )
      ) : (
        availableRooms.map((room) => (
          <RoomCard
            key={room.roomTypeId}
            name={room.roomTypeName}
            description={room.description}
            photos={room.photos ?? []}
            maxOccupancy={room.maxOccupancy}
            amenities={room.amenities}
            nightlyRate={room.nightlyRate}
            totalPrice={room.totalPrice}
            nights={nights}
            currency={property.currency}
            plans={ratePlans[room.roomTypeId] ?? []}
            onChoose={(plan) => onChoose(room, null, plan)}
          >
            {room.rooms && room.rooms.length > 1 && (
              <div className="border-t border-border pt-3">
                <Button
                  variant="quiet"
                  size="sm"
                  aria-expanded={browsing === room.roomTypeId}
                  onClick={() => setBrowsing(browsing === room.roomTypeId ? null : room.roomTypeId)}
                >
                  {browsing === room.roomTypeId ? 'Hide individual rooms' : `Pick a specific room (${room.availableCount} free)`}
                </Button>
                {browsing === room.roomTypeId && (
                  <ul className="mt-2 divide-y divide-border">
                    {room.rooms.map((individual) => (
                      <li key={individual.id} className="flex items-center justify-between gap-3 py-2">
                        <span className="min-w-0 text-sm">
                          <span className="font-medium">{individual.name}</span>
                          {individual.floor && <span className="text-muted">, floor {individual.floor}</span>}
                          <span className="block text-muted tabular">{formatCurrency(room.totalPrice, property.currency)} for {plural(nights, 'night')}</span>
                        </span>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => onChoose(room, individual, (ratePlans[room.roomTypeId] ?? []).length === 1 ? ratePlans[room.roomTypeId]![0]! : null)}
                        >
                          Choose {individual.name}
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </RoomCard>
        ))
      )}
    </div>
  );
}
