import { ConflictException } from '@nestjs/common';
import { randomInt } from 'crypto';
import { EntityManager } from 'typeorm';

// No 0/O or 1/I, which are easily confused when read aloud.
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const block = () => Array.from({ length: 4 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');

/** A random reference such as K7QX-92PM, unique across all properties. */
export async function generateBookingReference(manager: Pick<EntityManager, 'query'>): Promise<string> {
  for (let attempt = 0; attempt < 10; attempt++) {
    const ref = `${block()}-${block()}`;
    const existing = await manager.query(
      `SELECT 1 FROM bookings WHERE reference_number = $1 LIMIT 1`,
      [ref],
    );
    if (!existing || existing.length === 0) return ref;
  }
  throw new ConflictException('Could not generate a unique booking reference');
}
