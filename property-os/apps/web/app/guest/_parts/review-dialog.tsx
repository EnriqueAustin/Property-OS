'use client';

import { useState } from 'react';
import { Star } from 'lucide-react';
import { Button, Dialog, Field, Notice, Textarea, cx } from '../../components/ui';
import { errorMessage, guestRequest } from '../../components/guest/guest-api';
import type { PortalBooking } from './types';

interface Props {
  open: boolean;
  onClose: () => void;
  onDone: () => void;
  booking: PortalBooking;
}

const CATEGORIES = [
  { key: 'overallRating', label: 'Overall' },
  { key: 'cleanlinessRating', label: 'Cleanliness' },
  { key: 'comfortRating', label: 'Comfort' },
  { key: 'serviceRating', label: 'Service' },
  { key: 'locationRating', label: 'Location' },
  { key: 'valueRating', label: 'Value for money' },
] as const;

type Ratings = Record<(typeof CATEGORIES)[number]['key'], number>;

function RatingInput({ label, value, onChange }: { label: string; value: number; onChange: (n: number) => void }) {
  return (
    <div role="radiogroup" aria-label={label}>
      <div className="flex items-center justify-between">
        <span className="text-sm font-medium">{label}</span>
        <span className="text-sm text-muted tabular">{value} of 5</span>
      </div>
      <div className="flex">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={value === n}
            aria-label={`${n} of 5`}
            onClick={() => onChange(n)}
            className="grid size-11 place-items-center rounded-md hover:bg-sunken"
          >
            <Star size={24} className={cx(n <= value ? 'fill-attention text-attention' : 'text-control')} aria-hidden />
          </button>
        ))}
      </div>
    </div>
  );
}

export function ReviewDialog({ open, onClose, onDone, booking }: Props) {
  const [ratings, setRatings] = useState<Ratings>({ overallRating: 5, cleanlinessRating: 5, comfortRating: 5, serviceRating: 5, locationRating: 5, valueRating: 5 });
  const [comment, setComment] = useState('');
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');

  const submit = async () => {
    setWorking(true);
    setError('');
    try {
      await guestRequest('/public/reviews', {
        method: 'POST',
        body: { referenceNumber: booking.referenceNumber, email: booking.guest.email, ...ratings, comment: comment.trim() || undefined },
      });
      onDone();
      onClose();
    } catch (err) {
      setError(errorMessage(err, 'We could not send your review.'));
    }
    setWorking(false);
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={`Review your stay at ${booking.property.name}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} loading={working}>
            Send review
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {CATEGORIES.map(({ key, label }) => (
          <RatingInput key={key} label={label} value={ratings[key]} onChange={(n) => setRatings({ ...ratings, [key]: n })} />
        ))}
        <Field label="Your comments" optional>
          <Textarea value={comment} onChange={(e) => setComment(e.target.value)} rows={4} placeholder="Tell future guests about your stay" />
        </Field>
        {error && <Notice tone="critical">{error}</Notice>}
      </div>
    </Dialog>
  );
}
