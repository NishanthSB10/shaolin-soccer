import { randomBytes, randomInt } from 'node:crypto';
import { MAX_NAME, ROOM_CODE_ALPHABET, ROOM_CODE_LEN } from '@ds/shared';

export const randomCode = (): string => { let s = ''; for (let i = 0; i < ROOM_CODE_LEN; i++) s += ROOM_CODE_ALPHABET[randomInt(ROOM_CODE_ALPHABET.length)]; return s; };
export const randomId = (): string => randomBytes(4).toString('hex');
export const randomToken = (): string => randomBytes(18).toString('base64url');

/** Strips control, zero-width and bidi characters, collapses blanks, caps the length. */
export function cleanName(v: unknown): string {
  if (typeof v !== 'string') return 'Player';
  const s = v.slice(0, 200).replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g, '').replace(/\s+/g, ' ').trim();
  return Array.from(s).slice(0, MAX_NAME).join('') || 'Player';
}

/** Integer in [lo, hi] or null. */
export const int = (v: unknown, lo: number, hi: number): number | null => (typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi ? v : null);

/** Token bucket. */
export class Bucket {
  private tokens: number; private last = performance.now();
  constructor(private cap: number, private perSec: number) { this.tokens = cap; }
  take(): boolean {
    const now = performance.now();
    this.tokens = Math.min(this.cap, this.tokens + (now - this.last) / 1000 * this.perSec); this.last = now;
    if (this.tokens < 1) return false;
    this.tokens--; return true;
  }
}
